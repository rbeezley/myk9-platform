-- MYK9-3780: two open card pages can never both collect the same entry form balance.
--
-- stripe-payment-link and stripe-checkout reserve what a page will collect for entries that
-- already exist BEFORE they open it. A reservation outlives the cart or link that made it: it
-- stops counting only when
--   * the page's payment was recorded (its stripe_orders or refund_requests row exists), or
--   * the edge function saw Stripe answer that the page can no longer be paid, and deleted it, or
--   * the page never got a Stripe id within two minutes. Its URL was never handed out: the
--     function hands one out only after writing the id onto every row it reserved.
--
-- The caller closes a conflicting page at Stripe and asks again; the database never decides on
-- its own clock that a page is closed. The rule for what a form owes is
-- private.enrollment_due_cents, less classes stamped paid whose order is not recorded yet
-- (the same rule as _shared/formDueCap.ts).
--
-- DEPLOY ORDER: stripe-payment-link and stripe-checkout FIRST, then this migration at once.
-- Until it is applied the new functions refuse to open a page for existing entries ("try again
-- in a moment"), so no page can open unreserved, and the backfill at the end of this file
-- reserves every page the old functions left open.

create table public.card_page_reservations (
  page_id uuid not null,
  -- The row that carries the money: the first entry of a move-up chain.
  money_root_entry_id uuid not null references public.entries (id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  stripe_checkout_session_id text,
  reserved_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (page_id, money_root_entry_id)
);

comment on table public.card_page_reservations is
  'MYK9-3780: what each open Stripe page will collect for existing entries. Written only by stripe-payment-link and stripe-checkout; a row without a Stripe id lapses two minutes after reserved_at.';

create index card_page_reservations_root_idx
  on public.card_page_reservations (money_root_entry_id);
create index card_page_reservations_session_idx
  on public.card_page_reservations (stripe_checkout_session_id);

alter table public.card_page_reservations enable row level security;
alter table public.card_page_reservations force row level security;
revoke all on table public.card_page_reservations from public, anon, authenticated;
grant select, insert, update, delete on table public.card_page_reservations to service_role;

create policy card_page_reservations_deny_all
  on public.card_page_reservations
  for all
  to anon, authenticated
  using (false)
  with check (false);

-- p_lines: [{"entry_id": uuid, "amount_cents": int}], service fee excluded.
-- p_session_id: set when the page already exists (a cart page being reused).
-- Answers {"outcome": ...}:
--   reserved  the page may be opened (or, with p_session_id, handed out again); "classes" is
--             how many rows it holds, all of which must still be there to be tied
--   not_due   one of these classes is already paid, waived or refunded
--   over_due  the form owes less than these lines, whatever else is open
--   conflict  "session_id" can still collect this money: close it at Stripe, ask again
--   opening   another request is opening a page for this money right now
create function public.reserve_card_page(
  p_page_id uuid,
  p_lines jsonb,
  p_session_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_roots uuid[];
  v_amounts integer[];
  v_forms uuid[];
  v_conflict record;
begin
  with recursive line as (
    select (l ->> 'entry_id')::uuid as entry_id, (l ->> 'amount_cents')::integer as amount_cents
    from pg_catalog.jsonb_array_elements(p_lines) l
  ), chain as (
    select line.entry_id, line.amount_cents, e.id, e.moved_from_entry_id, 0 as hop
    from line join public.entries e on e.id = line.entry_id
    union all
    select chain.entry_id, chain.amount_cents, e.id, e.moved_from_entry_id, chain.hop + 1
    from chain join public.entries e on e.id = chain.moved_from_entry_id
    where chain.hop < 16
  ), root as (
    select distinct on (entry_id) entry_id, amount_cents, id
    from chain order by entry_id, hop desc
  ), per_root as (
    select id, sum(amount_cents)::integer as amount_cents from root group by id
  )
  select array_agg(id order by id), array_agg(amount_cents order by id)
    into v_roots, v_amounts
    from per_root
   where (select count(*) from root) = pg_catalog.jsonb_array_length(p_lines);
  if v_roots is null then
    raise exception 'reserve_card_page: an entry was not found' using errcode = 'P0002';
  end if;

  -- Lock each class first, then its form, always in the same order. The class key matters on
  -- its own: a wait-list class has no form until it is paid.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('card_page:' || k.id::text, 0))
  from (select r as id from unnest(v_roots) r order by r) k;

  -- A class whose stored fee is empty adds nothing to its form's total, so the total does not
  -- limit it (_shared/formDueCap.ts).
  select coalesce(array_agg(distinct e.registration_id), '{}') into v_forms
    from public.entries e
   where e.id = any (v_roots) and e.registration_id is not null and e.entry_fee > 0;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('card_page:' || k.id::text, 0))
  from (select f as id from unnest(v_forms) f order by f) k;

  -- Drop what can collect nothing any more, before anything is counted.
  delete from public.card_page_reservations r
   using public.entries e
   where e.id = r.money_root_entry_id
     and (e.id = any (v_roots) or e.registration_id = any (v_forms))
     and (
       (r.stripe_checkout_session_id is null
         and r.reserved_at < pg_catalog.clock_timestamp() - interval '2 minutes')
       or exists (select 1 from public.stripe_orders o
                   where o.stripe_checkout_session_id = r.stripe_checkout_session_id)
       or exists (select 1 from public.refund_requests q
                   where q.stripe_checkout_session_id = r.stripe_checkout_session_id)
     );

  -- One statement, so a payment recorded meanwhile is seen in full or not at all.
  with mine as (
    select e.id, e.registration_id, e.payment_status, m.amount_cents,
           coalesce(e.entry_fee > 0, false) as on_form
    from unnest(v_roots, v_amounts) as m(id, amount_cents)
    join public.entries e on e.id = m.id
  ), other as (
    select r.page_id, r.stripe_checkout_session_id, r.reserved_at, r.money_root_entry_id,
           r.amount_cents, e.registration_id, coalesce(e.entry_fee > 0, false) as on_form
    from public.card_page_reservations r
    join public.entries e on e.id = r.money_root_entry_id
    where (e.id = any (v_roots) or e.registration_id = any (v_forms))
      -- A class already stamped paid is out of the balance below.
      and e.payment_status = 'pending'
      and r.page_id <> p_page_id
      and (p_session_id is null or r.stripe_checkout_session_id is distinct from p_session_id)
  ), form as (
    select f.id,
           greatest(0, coalesce(private.enrollment_due_cents(f.id), 0) - coalesce((
             select sum(round(e.entry_fee * 100)) from public.entries e
              where e.registration_id = f.id and e.payment_status = 'paid'
                and e.stripe_payment_intent_id is not null and e.card_paid is not true
                and e.refund_amount is null and e.deleted_at is null and e.entry_fee > 0
           ), 0)) as due,
           (select sum(amount_cents) from mine where on_form and registration_id = f.id) as asked,
           coalesce((select sum(amount_cents) from other
                      where on_form and registration_id = f.id), 0) as held
    from unnest(v_forms) as f(id)
  ), verdict as (
    -- Another class's balance must never pay for a class that is no longer owed.
    select 'not_due' as outcome, null::text as session_id, -1 as rank, null::timestamptz as at
      from mine where payment_status is distinct from 'pending'
    union all
    select 'over_due', null, 0, null from form where asked > due
    union all
    -- The same class first, then the oldest page on a form that cannot cover them all.
    select case when o.stripe_checkout_session_id is null then 'opening' else 'conflict' end,
           o.stripe_checkout_session_id,
           case when o.money_root_entry_id = any (v_roots) then 1 else 2 end,
           o.reserved_at
      from other o
      left join form on form.id = o.registration_id and o.on_form
     where o.money_root_entry_id = any (v_roots) or form.asked + form.held > form.due
  )
  select outcome, session_id into v_conflict from verdict order by rank, at limit 1;
  if found then
    return pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'outcome', v_conflict.outcome, 'session_id', v_conflict.session_id));
  end if;

  delete from public.card_page_reservations
   where page_id = p_page_id or stripe_checkout_session_id = p_session_id;
  insert into public.card_page_reservations
    (page_id, money_root_entry_id, amount_cents, stripe_checkout_session_id)
  select p_page_id, m.id, m.amount_cents, p_session_id
    from unnest(v_roots, v_amounts) as m(id, amount_cents);
  return pg_catalog.jsonb_build_object(
    'outcome', 'reserved', 'classes', pg_catalog.cardinality(v_roots));
end;
$$;

comment on function public.reserve_card_page(uuid, jsonb, text) is
  'MYK9-3780: reserves what a Stripe page will collect for existing entries, or names the open page that already holds that money. Service role only.';

revoke all on function public.reserve_card_page(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.reserve_card_page(uuid, jsonb, text) to service_role;

-- Pages the old functions left open: links live 23 hours, cart pages 31 minutes. Reserving one
-- that has closed since is harmless, because the next page asks Stripe and frees it.
with recursive page as (
  select l.stripe_checkout_session_id as session_id, l.created_at, u.entry_id
    from public.entry_payment_links l, unnest(l.entry_ids) as u(entry_id)
   where l.status = 'open' and l.created_at > pg_catalog.clock_timestamp() - interval '24 hours'
  union
  select c.stripe_checkout_session_id, c.updated_at, i.entry_id
    from public.entry_carts c
    join public.entry_cart_items i on i.cart_id = c.id
   where c.stripe_checkout_session_id is not null and i.entry_id is not null
     and c.status in ('active', 'expired')
     and c.updated_at > pg_catalog.clock_timestamp() - interval '1 hour'
), chain as (
  select page.session_id, page.created_at, e.id, e.moved_from_entry_id, 0 as hop
    from page join public.entries e on e.id = page.entry_id
  union all
  select chain.session_id, chain.created_at, e.id, e.moved_from_entry_id, chain.hop + 1
    from chain join public.entries e on e.id = chain.moved_from_entry_id
   where chain.hop < 16
), root as (
  select distinct chain.session_id, chain.created_at, e.id, e.entry_fee
    from chain join public.entries e on e.id = chain.id
   where chain.moved_from_entry_id is null
)
insert into public.card_page_reservations
  (page_id, money_root_entry_id, amount_cents, stripe_checkout_session_id, reserved_at)
select pg_catalog.md5(session_id)::uuid, id,
       greatest(1, round(coalesce(entry_fee, 0) * 100))::integer, session_id, created_at
  from root;
