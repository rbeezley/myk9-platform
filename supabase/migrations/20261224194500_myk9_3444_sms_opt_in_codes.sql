-- MYK9-3444: a number is confirmed by code before it is stored as opted in, and
-- code sends are capped per account and across the platform.
--
--   * claim_sms_code_send replaces claim_sms_opt_in_attempt. It keeps the ten-minute
--     window and adds two 24-hour caps; hitting the platform cap raises an operator alert.
--   * sms_opt_in_codes holds the one pending code per account. Consent columns on
--     notification_preferences are written only after confirm_sms_opt_in_code says ok.
-- All of it is service-role only: sms-opt-in is the sole caller.

begin;

create table public.sms_opt_in_codes (
  auth_user_id uuid primary key references auth.users (id) on delete cascade,
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  code_hash text not null,
  consent_text_version text not null,
  opt_in_source text not null,
  attempts smallint not null default 0,
  expires_at timestamptz not null
);

alter table public.sms_opt_in_codes enable row level security;
alter table public.sms_opt_in_codes force row level security;
revoke all on table public.sms_opt_in_codes from public, anon, authenticated;
grant select, insert, update, delete on table public.sms_opt_in_codes to service_role;

create policy sms_opt_in_codes_deny_all
  on public.sms_opt_in_codes
  for all
  to anon, authenticated
  using (false)
  with check (false);

insert into private.person_merge_column_map (table_name, column_name, refers_to, rule, note)
values ('sms_opt_in_codes', 'auth_user_id', 'sign_in', 'stays', 'ten-minute pending code');

drop function public.claim_sms_opt_in_attempt(uuid, text);

create function public.claim_sms_code_send(
  p_auth_user_id uuid,
  p_phone_e164 text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_account_daily_cap constant integer := 5;
  c_platform_daily_cap constant integer := 200;
  v_recent timestamptz := pg_catalog.now() - interval '10 minutes';
  v_day timestamptz := pg_catalog.now() - interval '24 hours';
  v_account_recent integer;
  v_phone_recent integer;
  v_account_day integer;
  v_platform_day integer;
begin
  if p_auth_user_id is null
     or p_phone_e164 is null
     or p_phone_e164 !~ '^\+[1-9][0-9]{6,14}$'
  then
    return 'invalid';
  end if;

  -- One lock for every claim: the platform count must be serialized, and send
  -- volume is far below where that matters.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('sms-code-send', 0)
  );

  delete from public.sms_opt_in_attempts where attempted_at < v_day;

  select
    count(*) filter (where auth_user_id = p_auth_user_id and attempted_at >= v_recent),
    count(*) filter (where phone_e164 = p_phone_e164 and attempted_at >= v_recent),
    count(*) filter (where auth_user_id = p_auth_user_id),
    count(*)
  into v_account_recent, v_phone_recent, v_account_day, v_platform_day
  from public.sms_opt_in_attempts;

  if v_account_recent >= 3 or v_phone_recent >= 3 then
    return 'too_soon';
  end if;
  if v_account_day >= c_account_daily_cap then
    return 'account_daily_cap';
  end if;
  if v_platform_day >= c_platform_daily_cap then
    return 'platform_daily_cap';
  end if;

  insert into public.sms_opt_in_attempts (auth_user_id, phone_e164)
  values (p_auth_user_id, p_phone_e164);

  -- Alert on the send that uses up the day's allowance, not on the next refusal.
  if v_platform_day + 1 >= c_platform_daily_cap then
    insert into public.operator_alerts (source, severity, title, detail, dedupe_key)
    values (
      'sms-opt-in',
      'error',
      'Text alert sign-ups stopped: daily limit reached',
      pg_catalog.jsonb_build_object('cap', c_platform_daily_cap, 'window', '24 hours'),
      'platform-daily-cap'
    )
    on conflict (source, dedupe_key) where resolved_at is null and dedupe_key is not null
    do nothing;
  end if;
  return 'ok';
end;
$$;

revoke all on function public.claim_sms_code_send(uuid, text)
  from public, anon, authenticated;
grant execute on function public.claim_sms_code_send(uuid, text) to service_role;

-- Checks and counts in one locked step, so parallel guesses cannot exceed the
-- attempt limit. A matching code is consumed.
create function public.confirm_sms_opt_in_code(
  p_auth_user_id uuid,
  p_phone_e164 text,
  p_code_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_attempts constant integer := 5;
  v_row public.sms_opt_in_codes%rowtype;
begin
  select * into v_row
  from public.sms_opt_in_codes
  where auth_user_id = p_auth_user_id and phone_e164 = p_phone_e164
  for update;

  if not found or v_row.expires_at <= pg_catalog.now() or v_row.attempts >= c_max_attempts then
    return pg_catalog.jsonb_build_object('status', 'expired');
  end if;

  if p_code_hash is distinct from v_row.code_hash then
    update public.sms_opt_in_codes
    set attempts = attempts + 1
    where auth_user_id = p_auth_user_id;
    -- The last allowed guess locks the code, so say it is spent rather than "try again".
    return pg_catalog.jsonb_build_object(
      'status', case when v_row.attempts + 1 >= c_max_attempts then 'expired' else 'wrong' end
    );
  end if;

  delete from public.sms_opt_in_codes where auth_user_id = p_auth_user_id;
  return pg_catalog.jsonb_build_object(
    'status', 'ok',
    'consent_text_version', v_row.consent_text_version,
    'source', v_row.opt_in_source
  );
end;
$$;

revoke all on function public.confirm_sms_opt_in_code(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.confirm_sms_opt_in_code(uuid, text, text) to service_role;

-- An abandoned sign-up leaves a number and a code hash behind; nothing else
-- would ever remove it.
select cron.unschedule('sms-opt-in-code-cleanup')
where exists (select 1 from cron.job where jobname = 'sms-opt-in-code-cleanup');

select cron.schedule(
  'sms-opt-in-code-cleanup',
  '17 * * * *',
  $cron$delete from public.sms_opt_in_codes where expires_at <= pg_catalog.now()$cron$
);

commit;

notify pgrst, 'reload schema';
