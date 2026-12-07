-- MYK9-2846: behavioral test for the stored Waitlist decision, entry_status
-- 'waitlisted' (20261207053300_myk9_2846_waitlisted_entry_status.sql).
--
-- Executes the INSTALLED constraint, functions and triggers (never a source-string
-- contract). Run with psql -X -v ON_ERROR_STOP=1 against a migrated local database;
-- every fixture rolls back. A clean run prints PASS notices.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/myk9_2846_waitlisted_entry_status_test.sql
--
-- Covers: the entries CHECK constraint stores 'waitlisted'; a waitlisted entry keeps
-- its spot in every capacity reader (owner decision 2026-12-07); it has no place in
-- the run order; and accepting it is a new acceptance (armband assigned, confirmation
-- email reset to pending).

begin;

create function pg_temp.id(suffix text) returns uuid language sql immutable as $f$
  select ('00000000-0000-0000-0000-00000284' || lpad(suffix, 4, '0'))::uuid
$f$;

create function pg_temp.expect_eq(actual text, expected text, label text) returns void
language plpgsql as $f$
begin
  if actual is distinct from expected then
    raise exception 'FAIL %: expected %, got %', label, expected, actual;
  end if;
  raise notice 'PASS %', label;
end;
$f$;

insert into public.clubs (id, name) values (pg_temp.id('1'), 'MYK9-2846 Club');

insert into public.shows (id, name, organization, start_date, end_date, club_id, status,
  entry_close_date)
values (pg_temp.id('2'), 'MYK9-2846 Show', 'AKC', current_date + 14, current_date + 14,
  pg_temp.id('1'), 'published', now() + interval '7 days');

insert into public.trials (id, show_id, name, date, registry_id)
values (pg_temp.id('3'), pg_temp.id('2'), 'MYK9-2846 Trial', current_date + 14, 'AKC');

-- A class with one spot (limit 1). Wait list off, so a refused entry is 'denied'.
insert into public.classes (id, trial_id, name, status, max_entries)
values (pg_temp.id('11'), pg_temp.id('3'), 'Container Novice A', 'upcoming', 1);
update public.classes set allow_waitlist = false where id = pg_temp.id('11');

insert into public.people (id, first_name, last_name, auth_user_id)
values (pg_temp.id('21'), 'MYK9-2846', 'Owner', pg_temp.id('31'));

insert into public.dogs (id, name, call_name, breed, owner_id)
select pg_temp.id(n::text), 'MYK9-2846 Dog ' || n, 'Dog' || n, 'Beagle', pg_temp.id('21')
from generate_series(41, 42) n;

insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select pg_temp.id(n::text), 'AKC (American Kennel Club)', 'SR2846' || n, true
from generate_series(41, 42) n;

-- Entry 51 holds the class's only spot and is pending review.
insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id,
  entry_status, payment_status, entry_fee, check_in_status, is_scored)
values (pg_temp.id('51'), pg_temp.id('41'), pg_temp.id('11'), pg_temp.id('2'), pg_temp.id('3'),
  pg_temp.id('21'), 'submitted', 'pending', 25, 'no-status', false);

-- ---------------------------------------------------------------------------
-- W1. The secretary's Waitlist decision is stored.
-- ---------------------------------------------------------------------------
update public.entries set entry_status = 'waitlisted' where id = pg_temp.id('51');
select pg_temp.expect_eq(
  (select entry_status from public.entries where id = pg_temp.id('51')),
  'waitlisted', 'W1 the entries CHECK constraint stores waitlisted');

-- ---------------------------------------------------------------------------
-- W2. A waitlisted entry keeps its spot in every capacity reader.
-- ---------------------------------------------------------------------------
set local role service_role;
select pg_temp.expect_eq(
  (select a.entry_count::text || '/' || a.class_full::text
     from public.class_entry_availability(array[pg_temp.id('11')]) a),
  '1/true', 'W2a class_entry_availability counts the waitlisted entry');
select pg_temp.expect_eq(
  (select c.outcome
     from public.evaluate_entry_capacity(
       pg_temp.id('11'), pg_temp.id('42'), null, null, 'organizer', false) c),
  'denied', 'W2b evaluate_entry_capacity refuses a second dog into the held spot');
select pg_temp.expect_eq(
  (select c.confirmed_count::text || '/' || c.is_available::text
     from public.check_class_availability(pg_temp.id('11')) c),
  '1/false', 'W2c check_class_availability counts the waitlisted entry');
reset role;

-- ---------------------------------------------------------------------------
-- W3. A waitlisted entry has no place in the run order, like a pending one.
-- ---------------------------------------------------------------------------
select pg_temp.expect_eq(
  coalesce(private.run_order_line_state('waitlisted', 'no-status', null, false, false, false), 'none'),
  'none', 'W3 run_order_line_state gives a waitlisted entry no place in line');

-- ---------------------------------------------------------------------------
-- W4. Accepting a waitlisted entry is a new acceptance.
-- ---------------------------------------------------------------------------
update public.entries
   set confirmation_email_status = 'sent', confirmation_email_sent_at = now()
 where id = pg_temp.id('51');
update public.entries set entry_status = 'confirmed' where id = pg_temp.id('51');
select pg_temp.expect_eq(
  (select coalesce(confirmation_email_status, 'null') || '/'
          || (confirmation_email_sent_at is null)::text || '/'
          || (armband is not null)::text
     from public.entries where id = pg_temp.id('51')),
  'pending/true/true', 'W4 accept from the waitlist resets the confirmation and assigns an armband');

rollback;
