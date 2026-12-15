-- MYK9-3098: the early-entry discount end date sets the price.
--
-- Behavioral test for 20261215224300_myk9_3098_early_discount_sets_price.sql, run only in CI
-- (scripts/qa/run-behavioral-sql-tests.sh).
--
--   A. the pricing matrix: private.price_entry_fee for every row of the SHARED CASES table
--      below, on a show whose trial is in America/Chicago and whose discount ends a number of
--      days from today THERE. The client (getShowEntryFee.earlyDiscount.test.ts) and checkout
--      (authoritativeFee.earlyDiscount.test.ts) run the same rows, so all three agree.
--   B. only the price moves: private.price_entry_fee_core, which prices an EXISTING entry from
--      its stored flag (quote_class_change_fees), still charges the early price after the date
--   C. turning the date off (clearing it) brings the early price back for new entries
--   D. no API role can execute the new helper or the changed function
--
-- Fixtures roll back.

begin;

create function pg_temp.expect(label text, got text, want text)
returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL %: expected %, got %', label, want, got;
  end if;
  raise notice 'PASS %', label;
end;
$$;

insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000003098010', 'MYK9-3098 Club');

-- ---------------------------------------------------------------------------
-- A. The pricing matrix. One show, trial and class per row.
-- Columns: label, show pre-entry fee, show day-of fee, class fee, days from today (in the
-- show's zone) to the discount's last day (NULL = no date), day-of entry, expected fee.
-- Keep one row per line: the client and checkout tests parse these lines.
-- ---------------------------------------------------------------------------
create temp table discount_cases (
  n integer generated always as identity,
  label text, pre numeric, dos numeric, class_fee numeric, ends_in integer,
  day_of boolean, expected numeric
) on commit drop;

-- BEGIN SHARED CASES
insert into discount_cases (label, pre, dos, class_fee, ends_in, day_of, expected) values
  ('no discount date charges the early price', 25, 30, NULL, NULL, false, 25),
  ('discount ends tomorrow', 25, 30, NULL, 1, false, 25),
  ('discount ends today is still the early price', 25, 30, NULL, 0, false, 25),
  ('discount ended yesterday charges the day-of price', 25, 30, NULL, -1, false, 30),
  ('discount ended a week ago', 25, 30, NULL, -7, false, 30),
  ('discount ended, class fee adds the show surcharge', 25, 30, 40, -1, false, 45),
  ('discount on, class fee is its own fee', 25, 30, 40, 1, false, 40),
  ('discount ended, day-of fee equal to pre-entry changes nothing', 25, 25, NULL, -1, false, 25),
  ('discount ended, day-of fee below pre-entry changes nothing', 25, 20, NULL, -1, false, 25),
  ('discount ended, day-of fee 0 changes nothing', 25, 0, NULL, -1, false, 25),
  ('discount ended, no pre-entry fee changes nothing', NULL, 30, 40, -1, false, 40),
  ('discount on, day-of entry is the day-of price', 25, 30, NULL, 1, true, 30),
  ('discount ended, day-of entry', 25, 30, NULL, -1, true, 30);
-- END SHARED CASES

-- Every show starts 30 days from today in Chicago, takes day-of entries and closes on its
-- first trial day (the MYK9-3065 rule), so the discount date is a legal one.
insert into public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date,
                          pre_entry_fee, day_of_show_fee)
select ('00000000-0000-0000-0000-0000030981' || lpad(n::text, 2, '0'))::uuid,
       'MYK9-3098 Show ' || n, 'AKC',
       ((now() at time zone 'America/Chicago')::date + 30)::timestamp at time zone 'UTC',
       ((now() at time zone 'America/Chicago')::date + 30)::timestamp at time zone 'UTC',
       '00000000-0000-0000-0000-000003098010', 'draft',
       ((now() at time zone 'America/Chicago')::date - 30)::timestamp at time zone 'UTC',
       ((now() at time zone 'America/Chicago')::date + 30)::timestamp at time zone 'UTC',
       pre, dos
  from discount_cases;

insert into public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
select ('00000000-0000-0000-0000-0000030982' || lpad(n::text, 2, '0'))::uuid,
       ('00000000-0000-0000-0000-0000030981' || lpad(n::text, 2, '0'))::uuid,
       'MYK9-3098 Trial ' || n, (now() at time zone 'America/Chicago')::date + 30,
       'AKC', 'Scent Work', 'America/Chicago'
  from discount_cases;

insert into public.classes (id, trial_id, name, element, level, status, status_source, entry_fee)
select ('00000000-0000-0000-0000-0000030983' || lpad(n::text, 2, '0'))::uuid,
       ('00000000-0000-0000-0000-0000030982' || lpad(n::text, 2, '0'))::uuid,
       'MYK9-3098 Class ' || n, 'Container', 'Novice', 'upcoming', 'manual', class_fee
  from discount_cases;

update public.shows s
   set accepts_day_of_entries = true,
       early_discount_ends_on = (now() at time zone 'America/Chicago')::date + c.ends_in
  from discount_cases c
 where s.id = ('00000000-0000-0000-0000-0000030981' || lpad(c.n::text, 2, '0'))::uuid;

do $$
declare
  r     record;
  v_fee numeric;
begin
  for r in select * from discount_cases order by n loop
    select p.fee into v_fee
      from private.price_entry_fee(
             ('00000000-0000-0000-0000-0000030981' || lpad(r.n::text, 2, '0'))::uuid,
             ('00000000-0000-0000-0000-0000030983' || lpad(r.n::text, 2, '0'))::uuid,
             r.day_of, false) p;
    perform pg_temp.expect('price: ' || r.label, v_fee::numeric(10,2)::text,
                           r.expected::numeric(10,2)::text);
  end loop;
end $$;

-- The zone is the show's. Pacific/Kiritimati (UTC+14) is always on a later calendar day than
-- Pacific/Pago_Pago (UTC-11). Row 3's discount is set to end today in Pago Pago: a show held
-- there still has the discount, the same show held in Kiritimati does not.
update public.shows set early_discount_ends_on = (now() at time zone 'Pacific/Pago_Pago')::date
 where id = '00000000-0000-0000-0000-000003098103';
update public.trials set timezone = 'Pacific/Pago_Pago'
 where id = '00000000-0000-0000-0000-000003098203';
select pg_temp.expect('A zone: last discount day where the show is held',
  (select p.fee from private.price_entry_fee(
     '00000000-0000-0000-0000-000003098103', '00000000-0000-0000-0000-000003098303', false, false) p
  )::numeric(10,2)::text, '25.00');
update public.trials set timezone = 'Pacific/Kiritimati'
 where id = '00000000-0000-0000-0000-000003098203';
select pg_temp.expect('A zone: already the next day where the show is held',
  (select p.fee from private.price_entry_fee(
     '00000000-0000-0000-0000-000003098103', '00000000-0000-0000-0000-000003098303', false, false) p
  )::numeric(10,2)::text, '30.00');

-- ---------------------------------------------------------------------------
-- B. Only the price of a NEW entry moves. The core prices from the flag it is given
--    (an existing entry's stored is_day_of_show), so the ended discount does not
--    re-price it. Row 4: discount ended yesterday.
-- ---------------------------------------------------------------------------
select pg_temp.expect('B core keeps the stored tier',
  (select c.fee from private.price_entry_fee_core(
     '00000000-0000-0000-0000-000003098104', '00000000-0000-0000-0000-000003098304', false, false) c
  )::numeric(10,2)::text, '25.00');
select pg_temp.expect('B helper says the discount is over',
  private.show_early_discount_over('00000000-0000-0000-0000-000003098104')::text, 'true');
select pg_temp.expect('B helper on an unknown show is false',
  private.show_early_discount_over('00000000-0000-0000-0000-000003098999')::text, 'false');

-- ---------------------------------------------------------------------------
-- C. Clearing the date brings the early price back.
-- ---------------------------------------------------------------------------
update public.shows set early_discount_ends_on = null
 where id = '00000000-0000-0000-0000-000003098104';
select pg_temp.expect('C cleared date is the early price',
  (select p.fee from private.price_entry_fee(
     '00000000-0000-0000-0000-000003098104', '00000000-0000-0000-0000-000003098304', false, false) p
  )::numeric(10,2)::text, '25.00');

-- ---------------------------------------------------------------------------
-- D. No API role can execute the helper or the pricing function.
-- ---------------------------------------------------------------------------
do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(v_role, 'private.show_early_discount_over(uuid)', 'EXECUTE') then
      raise exception 'FAIL D % can execute private.show_early_discount_over', v_role;
    end if;
    if has_function_privilege(v_role, 'private.price_entry_fee(uuid, uuid, boolean, boolean)', 'EXECUTE') then
      raise exception 'FAIL D % can execute private.price_entry_fee', v_role;
    end if;
  end loop;
  raise notice 'PASS D no API role executes the pricing functions';
end $$;

rollback;
