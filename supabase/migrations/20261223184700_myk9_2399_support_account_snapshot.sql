-- MYK9-2399: a read-only account snapshot on the support ticket.
--
-- When a person writes in ("did my entry go through?"), the operator (a site
-- admin) opens that person's entries, waitlist places, payments, unfinished carts
-- and account facts from the ticket, without asking for a screenshot.
-- Plan: docs/plan-support-view-as-user.md. Owner decisions: 2026-11-25 (read-only,
-- server-enforced, every look logged, the person told on the ticket) and
-- 2026-12-23 ("snapshot now, real screens later"; the full viewer is MYK9-3417).
--
-- What the function writes, and nothing else:
--   * one append-only row in support_account_views per look;
--   * on the FIRST look at a ticket, one ordinary operator reply on that ticket
--     telling the person their account was viewed. It is not a private note, so
--     trg_notify_support_message pushes and emails it like any reply.
-- The person's own data is only read. No token for the person is minted, so
-- GoTrue, Storage, Realtime and edge functions never see their identity.
--
-- How "own" is resolved: the reads run with request.jwt.claims switched, for this
-- transaction only, to the ticket owner, and switched back before returning. So
-- view_authenticated_entry_results (owner-run, security_invoker = false) answers
-- is_own_entry and masks unreleased results exactly as it does for the person's
-- own My Shows read, and get_my_person_id() / my_entry_payment_link_session_ids()
-- resolve the person, as stripe_orders_select does. Base tables are read by this
-- definer function with RLS bypassed, so every base-table read below restates the
-- person's own-row predicate explicitly and drops every admin branch.

begin;

-- ---------------------------------------------------------------------------
-- 1. The log: append-only, no client access at all.
-- ---------------------------------------------------------------------------
create table if not exists public.support_account_views (
  id uuid primary key default gen_random_uuid(),
  -- No foreign keys on purpose: deleting a ticket or an account must not rewrite
  -- (cascade-update or delete) the record that someone looked.
  ticket_id uuid not null,
  operator_id uuid not null,
  viewed_user_id uuid not null,
  viewed_at timestamptz not null default now(),
  -- The automatic reply posted by this look, when it was the ticket's first.
  note_message_id uuid
);

comment on table public.support_account_views is
  'MYK9-2399: one row per operator look at a ticket owner''s account snapshot. Append-only (trigger), written only by open_support_account_snapshot, never readable by clients.';

create index if not exists support_account_views_ticket_idx
  on public.support_account_views (ticket_id, viewed_at desc);
create index if not exists support_account_views_viewed_user_idx
  on public.support_account_views (viewed_user_id, viewed_at desc);

alter table public.support_account_views enable row level security;
alter table public.support_account_views force row level security;

revoke all on public.support_account_views from public, anon, authenticated;
grant select, insert on public.support_account_views to service_role;

drop policy if exists support_account_views_deny_all on public.support_account_views;
create policy support_account_views_deny_all on public.support_account_views
  for all to anon, authenticated using (false) with check (false);

create or replace function public.support_account_views_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'support_account_views is append-only'
    using errcode = '42501';
end;
$$;

revoke all on function public.support_account_views_append_only() from public, anon, authenticated;

drop trigger if exists trg_support_account_views_append_only on public.support_account_views;
create trigger trg_support_account_views_append_only
  before update or delete on public.support_account_views
  for each row execute function public.support_account_views_append_only();

drop trigger if exists trg_support_account_views_no_truncate on public.support_account_views;
create trigger trg_support_account_views_no_truncate
  before truncate on public.support_account_views
  for each statement execute function public.support_account_views_append_only();

-- ---------------------------------------------------------------------------
-- 2. The snapshot read.
-- ---------------------------------------------------------------------------
create or replace function public.open_support_account_snapshot(p_ticket_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_operator uuid := auth.uid();
  v_target uuid;
  v_target_person uuid;
  v_operator_first text;
  v_note_id uuid;
  v_prior_claims text := current_setting('request.jwt.claims', true);
  v_prior_sub text := current_setting('request.jwt.claim.sub', true);
  v_entries jsonb;
  v_waitlist jsonb;
  v_payments jsonb;
  v_carts jsonb;
  v_account jsonb;
begin
  if v_operator is null or not public.is_site_admin() then
    raise exception 'Only the myK9 operator can view an account snapshot'
      using errcode = '42501';
  end if;

  if p_ticket_id is null then
    raise exception 'A support ticket is required' using errcode = '22023';
  end if;

  select t.owner_id into v_target
  from public.support_tickets t
  where t.id = p_ticket_id;

  if not found then
    raise exception 'Support ticket not found' using errcode = 'P0002';
  end if;

  if v_target is null then
    raise exception 'This ticket has no account to view' using errcode = '22023';
  end if;

  if v_target = v_operator then
    raise exception 'This is your own ticket' using errcode = '22023';
  end if;

  -- One first-look note per ticket, even when two tabs open it at once.
  perform pg_advisory_xact_lock(hashtextextended('support_account_views:' || p_ticket_id::text, 0));

  if not exists (
    select 1 from public.support_account_views v where v.ticket_id = p_ticket_id
  ) then
    select nullif(btrim(p.first_name), '') into v_operator_first
    from public.people p
    where p.auth_user_id = v_operator
      and p.deleted_at is null
    order by p.created_at
    limit 1;

    insert into public.support_ticket_messages (
      ticket_id, sender_id, body, is_from_operator, is_private_note
    )
    values (
      p_ticket_id,
      v_operator,
      coalesce(v_operator_first, 'The myK9 team') ||
        ' from myK9 viewed your account to help with this question. ' ||
        'The view is read-only, so nothing was changed.',
      true,
      false
    )
    returning id into v_note_id;
  end if;

  insert into public.support_account_views (ticket_id, operator_id, viewed_user_id, note_message_id)
  values (p_ticket_id, v_operator, v_target, v_note_id);

  -- From here on, until the claims are restored, auth.uid() is the ticket owner.
  -- Only reads happen in this window.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_target::text, 'role', 'authenticated', 'aud', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_target::text, true);

  begin
    v_target_person := public.get_my_person_id();

    select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.show_start_date desc nulls last, x.trial_date, x.class_name), '[]'::jsonb)
    into v_entries
    from (
      select
        v.id,
        v.show_id,
        v.show_name,
        v.show_start_date,
        t.date as trial_date,
        t.name as trial_name,
        v.class_name,
        coalesce(nullif(v.dog_call_name, ''), v.dog_name) as dog_name,
        v.handler,
        v.entry_status,
        v.payment_status,
        v.payment_method,
        v.check_in_status,
        v.entry_fee,
        v.armband,
        v.is_scored,
        v.result_status,
        v.is_finished,
        v.refund_amount,
        v.refunded_at,
        v.withdrawal_reason_code,
        v.deleted_at,
        v.created_at
      from public.view_authenticated_entry_results v
      left join public.trials t on t.id = v.trial_id
      where v.is_own_entry
        and (v.show_start_date is null or v.show_start_date >= current_date - 60)
      order by v.show_start_date desc nulls last
      limit 200
    ) x;

    select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.show_start_date desc nulls last, x.created_at), '[]'::jsonb)
    into v_waitlist
    from (
      select
        w.id,
        w.status,
        w.position,
        w.offered_at,
        w.offer_expires_at,
        w.created_at,
        c.name as class_name,
        t.date as trial_date,
        s.id as show_id,
        s.name as show_name,
        s.start_date as show_start_date,
        coalesce(nullif(d.call_name, ''), d.name) as dog_name
      from public.waitlist_entries w
      join public.exhibitor_profiles ep on ep.id = w.exhibitor_id
      join public.classes c on c.id = w.class_id
      left join public.trials t on t.id = c.trial_id
      left join public.shows s on s.id = t.show_id
      left join public.dogs d on d.id = w.dog_id
      where ep.auth_user_id = v_target
        and w.status in ('waiting', 'offered')
      order by s.start_date desc nulls last
      limit 50
    ) x;

    select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into v_payments
    from (
      select
        o.id,
        o.status,
        o.order_type,
        o.amount_cents,
        o.refunded_cents,
        o.paid_at,
        o.refunded_at,
        o.created_at,
        o.show_id,
        s.name as show_name,
        coalesce(cardinality(o.entry_ids), 0) as entry_count
      from public.stripe_orders o
      left join public.shows s on s.id = o.show_id
      -- stripe_orders_select without its is_platform_admin() branch.
      where (
          v_target_person is not null
          and o.customer_id in (
            select sc.id from public.stripe_customers sc where sc.person_id = v_target_person
          )
        )
        or (
          o.customer_id is null
          and o.stripe_checkout_session_id in (
            select public.my_entry_payment_link_session_ids()
          )
        )
      order by o.created_at desc
      limit 20
    ) x;

    select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.updated_at desc), '[]'::jsonb)
    into v_carts
    from (
      select
        ec.id,
        ec.status,
        ec.total_cents,
        ec.expires_at,
        ec.created_at,
        ec.updated_at,
        (ec.stripe_checkout_session_id is not null) as checkout_started,
        ec.show_id,
        s.name as show_name,
        (select count(*) from public.entry_cart_items i where i.cart_id = ec.id) as item_count
      from public.entry_carts ec
      join public.exhibitor_profiles ep on ep.id = ec.exhibitor_id
      left join public.shows s on s.id = ec.show_id
      where ep.auth_user_id = v_target
        and ec.status = 'active'
        and ec.updated_at >= now() - interval '30 days'
      order by ec.updated_at desc
      limit 10
    ) x;

    select jsonb_build_object(
      'person_id', v_target_person,
      'first_name', p.first_name,
      'last_name', p.last_name,
      'email', u.email,
      'last_sign_in_at', u.last_sign_in_at,
      'account_created_at', u.created_at,
      'dogs', coalesce((
        select jsonb_agg(coalesce(nullif(d.call_name, ''), d.name) order by d.call_name, d.name)
        from public.dogs d
        where v_target_person is not null
          and (d.owner_id = v_target_person or d.co_owner_id = v_target_person)
          and d.deleted_at is null
      ), '[]'::jsonb),
      'roles', coalesce((
        select jsonb_agg(distinct r.name)
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.auth_user_id = v_target
          and ur.is_active
          and (ur.expires_at is null or ur.expires_at > now())
      ), '[]'::jsonb)
    )
    into v_account
    from auth.users u
    left join public.people p on p.id = v_target_person
    where u.id = v_target;
  exception when others then
    perform set_config('request.jwt.claims', coalesce(v_prior_claims, ''), true);
    perform set_config('request.jwt.claim.sub', coalesce(v_prior_sub, ''), true);
    raise;
  end;

  perform set_config('request.jwt.claims', coalesce(v_prior_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_prior_sub, ''), true);

  return jsonb_build_object(
    'ticket_id', p_ticket_id,
    'viewed_user_id', v_target,
    'loaded_at', now(),
    'note_posted', v_note_id is not null,
    'account', coalesce(v_account, jsonb_build_object('person_id', v_target_person)),
    'entries', v_entries,
    'waitlist', v_waitlist,
    'payments', v_payments,
    'carts', v_carts
  );
end;
$$;

comment on function public.open_support_account_snapshot(uuid) is
  'MYK9-2399: site admin only. Logs the look, posts a one-time "viewed your account" reply on the ticket, and returns the ticket owner''s entries, waitlist places, payments, unfinished carts and account facts as that owner would see them. Reads only, apart from the log row and the note.';

revoke all on function public.open_support_account_snapshot(uuid) from public, anon;
grant execute on function public.open_support_account_snapshot(uuid) to authenticated;

commit;
