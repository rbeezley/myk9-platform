-- MYK9-2553: a completed show locks nothing for staff (owner decision 3, 2026-11-13).
--
-- On a show whose status is 'completed' (and whose dates are past, and whose class is
-- 'completed'), the club's secretary, writing as the authenticated role under RLS, can
--   1. correct a score,
--   2. edit an entry,
--   3. add a late entry,
--   4. change an entry's class, and change a class.
-- Each write must change exactly one row. This is a pin, not a new rule: the only
-- refusal on a finished show is the exhibitor's own withdrawal, pinned by
-- myk9_778_no_owner_withdraw_after_show_completed_test.sql (which also asserts the
-- secretary CAN withdraw there). If a write below is ever refused, the show-closeout
-- plan's decision 3 changed and the owner must be told.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh).

begin;

insert into public.roles (id, name, description, is_system)
values ('00000000-0000-0000-0000-000002553801', 'secretary', 'MYK9-2553 fixture', true)
on conflict (name) do nothing;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000002553001', 'MYK9-2553 Club');

insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000002553011', 'MYK9-2553 Closed Show', 'AKC',
  current_date - 5, current_date - 4, '00000000-0000-0000-0000-000002553001', 'completed');

insert into public.trials (id, show_id, name, date, registry_id, trial_type)
values ('00000000-0000-0000-0000-000002553021', '00000000-0000-0000-0000-000002553011',
  'MYK9-2553 Trial', current_date - 5, 'AKC', 'Scent Work');

insert into public.classes (id, trial_id, name, element, level, status, status_source)
values
  ('00000000-0000-0000-0000-000002553031', '00000000-0000-0000-0000-000002553021',
    'Container Novice A', 'Container', 'Novice', 'completed', 'manual'),
  ('00000000-0000-0000-0000-000002553032', '00000000-0000-0000-0000-000002553021',
    'Interior Novice A', 'Interior', 'Novice', 'completed', 'manual');

insert into public.dogs (id, name, call_name, breed, status)
select ('00000000-0000-0000-0000-00000255304' || n)::uuid, 'MYK9-2553 Dog ' || n, 'Dog' || n,
  'Beagle', 'active'
from generate_series(1, 4) n;

insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select ('00000000-0000-0000-0000-00000255304' || n)::uuid, 'AKC', 'SR255300' || n, true
from generate_series(1, 4) n;

insert into public.people (id, first_name, last_name, auth_user_id)
values ('00000000-0000-0000-0000-000002553051', 'MYK9-2553', 'Secretary',
  '00000000-0000-0000-0000-000002553151');

insert into public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
select '00000000-0000-0000-0000-000002553051', id, '00000000-0000-0000-0000-000002553001',
  true, '00000000-0000-0000-0000-000002553151'
from public.roles where name = 'secretary';

-- Scored entry (dog 1), plain entry (dog 2, to edit), entry to move class (dog 3).
-- Written as the table owner, so no RLS stands between the fixture and the show.
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
  is_scored, result_status, search_time_seconds)
values
  ('00000000-0000-0000-0000-000002553061', '00000000-0000-0000-0000-000002553041',
    '00000000-0000-0000-0000-000002553031', '00000000-0000-0000-0000-000002553011',
    '00000000-0000-0000-0000-000002553021', 'confirmed', true, 'nq', 61),
  ('00000000-0000-0000-0000-000002553062', '00000000-0000-0000-0000-000002553042',
    '00000000-0000-0000-0000-000002553031', '00000000-0000-0000-0000-000002553011',
    '00000000-0000-0000-0000-000002553021', 'confirmed', false, 'pending', 0),
  ('00000000-0000-0000-0000-000002553063', '00000000-0000-0000-0000-000002553043',
    '00000000-0000-0000-0000-000002553031', '00000000-0000-0000-0000-000002553011',
    '00000000-0000-0000-0000-000002553021', 'confirmed', false, 'pending', 0);

do $$
begin
  if (select status from public.shows where id = '00000000-0000-0000-0000-000002553011')
     is distinct from 'completed' then
    raise exception 'FAIL fixture: the show is not completed';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002553151', true);
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000002553151","role":"authenticated","app_metadata":{}}',
  true);

do $$
declare
  v_rows int;
  v_status text;
  v_result text;
  v_time numeric;
  v_class uuid;
  v_name text;
  v_handler text;
begin
  -- 1. Correct a score: nq -> qualified, with a new time.
  update public.entries
     set result_status = 'qualified', search_time_seconds = 45
   where id = '00000000-0000-0000-0000-000002553061';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'FAIL secretary score correction on a completed show changed % rows', v_rows;
  end if;
  select result_status, search_time_seconds into v_result, v_time
    from public.entries where id = '00000000-0000-0000-0000-000002553061';
  if v_result is distinct from 'qualified' or v_time is distinct from 45 then
    raise exception 'FAIL score correction not persisted: % / %', v_result, v_time;
  end if;
  raise notice 'PASS secretary corrects a score on a completed show';

  -- 2. Edit an entry.
  update public.entries set handler = 'MYK9-2553 Edited Handler'
   where id = '00000000-0000-0000-0000-000002553062';
  get diagnostics v_rows = row_count;
  select handler into v_handler
    from public.entries where id = '00000000-0000-0000-0000-000002553062';
  if v_rows <> 1 or v_handler is distinct from 'MYK9-2553 Edited Handler' then
    raise exception 'FAIL secretary entry edit on a completed show: % rows, handler %',
      v_rows, v_handler;
  end if;
  raise notice 'PASS secretary edits an entry on a completed show';

  -- 3. Add a late entry (the replicated desk INSERT).
  insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
    payment_status, entry_fee, is_day_of_show)
  values ('00000000-0000-0000-0000-000002553064', '00000000-0000-0000-0000-000002553044',
    '00000000-0000-0000-0000-000002553031', '00000000-0000-0000-0000-000002553011',
    '00000000-0000-0000-0000-000002553021', 'confirmed', 'pending', 25, true);
  get diagnostics v_rows = row_count;
  if v_rows <> 1 or not exists (
    select 1 from public.entries where id = '00000000-0000-0000-0000-000002553064'
  ) then
    raise exception 'FAIL secretary late entry on a completed show: % rows', v_rows;
  end if;
  raise notice 'PASS secretary adds a late entry on a completed show';

  -- 4a. Change an entry's class.
  update public.entries set class_id = '00000000-0000-0000-0000-000002553032'
   where id = '00000000-0000-0000-0000-000002553063';
  get diagnostics v_rows = row_count;
  select class_id into v_class
    from public.entries where id = '00000000-0000-0000-0000-000002553063';
  if v_rows <> 1 or v_class is distinct from '00000000-0000-0000-0000-000002553032'::uuid then
    raise exception 'FAIL secretary entry class change on a completed show: % rows, class %',
      v_rows, v_class;
  end if;
  raise notice 'PASS secretary moves an entry to another class on a completed show';

  -- 4b. Change a class itself.
  update public.classes set name = 'MYK9-2553 Renamed Class'
   where id = '00000000-0000-0000-0000-000002553032';
  get diagnostics v_rows = row_count;
  select name into v_name from public.classes
   where id = '00000000-0000-0000-0000-000002553032';
  if v_rows <> 1 or v_name is distinct from 'MYK9-2553 Renamed Class' then
    raise exception 'FAIL secretary class edit on a completed show: % rows, name %',
      v_rows, v_name;
  end if;
  raise notice 'PASS secretary changes a class on a completed show';

  select status into v_status from public.shows
   where id = '00000000-0000-0000-0000-000002553011';
  if v_status is distinct from 'completed' then
    raise exception 'FAIL the show left completed during the test: %', v_status;
  end if;
end;
$$;

reset role;
rollback;
