-- MYK9-2398: a weekly digest of the questions that keep coming in without an answer.
--
-- Two sources feed it:
--   1. support_tickets.question_tag: the one choice the owner makes in the Support Inbox, either a
--      question-bank id (S-03, E-05, ...) or 'new'. No free text, so the digest can count.
--   2. askq_unanswered_questions: AskQ questions the guides could not answer. It stores the question
--      text and the page route ONLY (no user, person, show or ticket id), so a row cannot be traced
--      back to anyone. Rows older than 90 days are deleted by the digest run itself.
--
-- The question text is written by the ask-myk9show edge function (service role); the digest reads it
-- with the same role. No client role has any access.

alter table public.support_tickets
  add column question_tag text null,
  -- When the tag was set. The digest counts a ticket in the week it was tagged, not the week it
  -- arrived, so a ticket tagged the morning after the digest still lands in the next one.
  add column question_tagged_at timestamptz null;

alter table public.support_tickets
  add constraint support_tickets_question_tagged_at_check
  check ((question_tag is null) = (question_tagged_at is null));

alter table public.support_tickets
  add constraint support_tickets_question_tag_check
  check (question_tag is null or question_tag = 'new' or question_tag ~ '^[A-Z]{1,3}-[0-9]{2,3}$');

-- The ticket owner may update their own ticket (status, replies), so RLS alone would let them set
-- the tag. Only a site admin (or a server-side caller with no end user, such as service_role) may
-- change either tag column.
create or replace function public.support_tickets_guard_question_tag()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null or (select public.is_site_admin()) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.question_tag is not null or new.question_tagged_at is not null then
      raise exception 'Only a site admin can tag a support ticket' using errcode = '42501';
    end if;
  elsif new.question_tag is distinct from old.question_tag
    or new.question_tagged_at is distinct from old.question_tagged_at then
    raise exception 'Only a site admin can tag a support ticket' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.support_tickets_guard_question_tag() from public, anon, authenticated;

create trigger support_tickets_guard_question_tag
  before insert or update on public.support_tickets
  for each row execute function public.support_tickets_guard_question_tag();

comment on column public.support_tickets.question_tag is
  'MYK9-2398: the question-bank id (docs/support/question-bank.md) this ticket is an instance of, or ''new'' when the bank has no entry yet. Set by a site admin in the Support Inbox.';

create table public.askq_unanswered_questions (
  id uuid primary key default gen_random_uuid(),
  question text not null check (length(trim(question)) between 1 and 2000),
  -- The page the user was on, with ids already replaced by :id. Never a query string.
  route text null check (route is null or length(route) <= 120),
  created_at timestamptz not null default now()
);

comment on table public.askq_unanswered_questions is
  'MYK9-2398: AskQ questions the guides could not answer. Question text and route only; deliberately no user, person or show column. Written by ask-myk9show, read and purged (90 days) by send-support-digest, both as service_role.';

create index idx_askq_unanswered_questions_created_at
  on public.askq_unanswered_questions (created_at desc);

alter table public.askq_unanswered_questions enable row level security;
alter table public.askq_unanswered_questions force row level security;

-- REQUIRED: default privileges in this project grant anon full CRUD on every new public table.
revoke all on public.askq_unanswered_questions from public, anon, authenticated;
grant select, insert, delete on public.askq_unanswered_questions to service_role;

create policy askq_unanswered_questions_deny_all
  on public.askq_unanswered_questions
  for all
  to anon, authenticated
  using (false)
  with check (false);

-- Cron entry point. Credentials come in as ARGUMENTS so the stored cron command names the secrets
-- and audit_cron_vault_secrets() can see them (same shape as request_registry_deadline_reminders).
create or replace function public.request_support_question_digest(
  p_base_url text,
  p_secret text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(p_base_url, '') is null or nullif(p_secret, '') is null then
    raise exception 'Missing Vault secret: edge_function_base_url or packet_cron_secret';
  end if;

  perform net.http_post(
    url := p_base_url || '/send-support-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || p_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

comment on function public.request_support_question_digest(text, text) is
  'MYK9-2398: cron entry point. Asks send-support-digest to send the weekly digest.';

revoke all on function public.request_support_question_digest(text, text)
  from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'support-question-digest';

-- Monday 8 AM Central. pg_cron runs in UTC and Central is UTC-6 or UTC-5, so it fires at both 13:00
-- and 14:00 UTC and the function sends only when it is 8 AM in America/Chicago (the other run is a
-- no-op). The mail provider's idempotency key makes a double run harmless anyway.
-- Scheduled only once `packet_cron_secret` exists, the same secret as the other cron functions.
do $schedule$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'packet_cron_secret') then
    raise warning '%',
      'packet_cron_secret is not in Vault, so the support-question-digest cron was NOT scheduled. '
      'Create it and the matching PACKET_CRON_SECRET function secret, then re-run the '
      'cron.schedule call in 20261208023100_myk9_2398_unanswered_question_digest.sql.';
    return;
  end if;

  perform cron.schedule(
    'support-question-digest',
    '0 13,14 * * 1',
    $job$
    select public.request_support_question_digest(
      (select decrypted_secret from vault.decrypted_secrets where name = 'edge_function_base_url'),
      (select decrypted_secret from vault.decrypted_secrets where name = 'packet_cron_secret')
    );
    $job$
  );
end
$schedule$;
