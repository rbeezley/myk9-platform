-- MYK9-2770: a recorded Withdrawn RESULT settles the dog, like Absent.
-- Behavioral test for 20261205222700_myk9_2770_withdrawn_result_settles.sql.
--
--   A. refresh_class_scoring_state: a class whose only unscored dog has a
--      withdrawn result is complete.
--   B. handle_entry_scoring_state_change: clearing a score on a dog with a
--      withdrawn result does not reopen a class completed by hand; clearing
--      the withdrawn (or any absent/excused/DQ) result itself does.
--   E. private.entry_is_accounted, the one SQL statement of the rule.
--   C. private.run_order_line_state: a withdrawn result is out of line.
--   D. ringside_complete_stale_class: the stale set leaves a withdrawn-result
--      dog out (so it matches the client's isRunnableEntry) and does not mark
--      it absent.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated local database; the
-- fixture rolls back. A clean run prints PASS notices.

begin;

alter table public.classes disable trigger trg_notify_class_status_push;
alter table public.classes disable trigger trg_notify_class_results_push;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000002770001', 'MYK9-2770 Club');

insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000002770002', 'MYK9-2770 Show', 'AKC',
  current_date, current_date, '00000000-0000-0000-0000-000002770001', 'published');

insert into public.trials (id, show_id, name, date, trial_number)
values ('00000000-0000-0000-0000-000002770003', '00000000-0000-0000-0000-000002770002',
  'MYK9-2770 Trial', current_date, '1');

insert into public.people (id, first_name, last_name, auth_user_id) values
  ('00000000-0000-0000-0000-000002770011', 'Jay', 'Judge', '00000000-0000-0000-0000-000002770101');

-- 021: derived class (A). 022: manual Complete class (B). 023: stale class (D).
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000002770021', '00000000-0000-0000-0000-000002770003',
   'Container Novice A', 'upcoming', 'Container', 'Novice', 'A'),
  ('00000000-0000-0000-0000-000002770023', '00000000-0000-0000-0000-000002770003',
   'Exterior Novice A', 'upcoming', 'Exterior', 'Novice', 'A');
insert into public.classes (id, trial_id, name, status, status_source, element, level, section) values
  ('00000000-0000-0000-0000-000002770022', '00000000-0000-0000-0000-000002770003',
   'Interior Novice A', 'completed', 'manual', 'Interior', 'Novice', 'A');
insert into public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at) values
  ('00000000-0000-0000-0000-000002770011', '00000000-0000-0000-0000-000002770002',
   '00000000-0000-0000-0000-000002770003', '00000000-0000-0000-0000-000002770023',
   'confirmed', now());

insert into public.dogs (id, name, call_name, breed, owner_id)
select ('00000000-0000-0000-0000-0000027700' || n)::uuid, 'Dog ' || n, 'Dog ' || n, 'Beagle',
       '00000000-0000-0000-0000-000002770011'
  from unnest(array['31','32','33','34','35','36']) as n;
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select ('00000000-0000-0000-0000-0000027700' || n)::uuid, 'AKC (American Kennel Club)',
       'SR2770' || n, true
  from unnest(array['31','32','33','34','35','36']) as n;

-- 131 scored, 132 withdrawn result (class 021); 133 scored + withdrawn result
-- (class 022); 134 scored, 135 unscored, 136 withdrawn result (class 023).
insert into public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, payment_status, entry_fee,
  is_scored, result_status, check_in_status, is_in_ring
) values
  ('00000000-0000-0000-0000-000002770131', '00000000-0000-0000-0000-000002770031',
   '00000000-0000-0000-0000-000002770021', '00000000-0000-0000-0000-000002770002',
   '00000000-0000-0000-0000-000002770003', '00000000-0000-0000-0000-000002770011',
   'confirmed', 'paid', 25, true, 'qualified', 'checked-in', false),
  ('00000000-0000-0000-0000-000002770132', '00000000-0000-0000-0000-000002770032',
   '00000000-0000-0000-0000-000002770021', '00000000-0000-0000-0000-000002770002',
   '00000000-0000-0000-0000-000002770003', '00000000-0000-0000-0000-000002770011',
   'confirmed', 'paid', 25, false, 'pending', 'checked-in', false),
  ('00000000-0000-0000-0000-000002770133', '00000000-0000-0000-0000-000002770033',
   '00000000-0000-0000-0000-000002770022', '00000000-0000-0000-0000-000002770002',
   '00000000-0000-0000-0000-000002770003', '00000000-0000-0000-0000-000002770011',
   'confirmed', 'paid', 25, true, 'withdrawn', 'checked-in', false),
  ('00000000-0000-0000-0000-000002770134', '00000000-0000-0000-0000-000002770034',
   '00000000-0000-0000-0000-000002770023', '00000000-0000-0000-0000-000002770002',
   '00000000-0000-0000-0000-000002770003', '00000000-0000-0000-0000-000002770011',
   'confirmed', 'paid', 25, true, 'qualified', 'checked-in', false),
  ('00000000-0000-0000-0000-000002770135', '00000000-0000-0000-0000-000002770035',
   '00000000-0000-0000-0000-000002770023', '00000000-0000-0000-0000-000002770002',
   '00000000-0000-0000-0000-000002770003', '00000000-0000-0000-0000-000002770011',
   'confirmed', 'paid', 25, false, 'pending', 'checked-in', false),
  ('00000000-0000-0000-0000-000002770136', '00000000-0000-0000-0000-000002770036',
   '00000000-0000-0000-0000-000002770023', '00000000-0000-0000-0000-000002770002',
   '00000000-0000-0000-0000-000002770003', '00000000-0000-0000-0000-000002770011',
   'confirmed', 'paid', 25, false, 'withdrawn', 'checked-in', false);

-- A. Recording Withdrawn as the last unscored dog's result completes the class.
do $$
declare
  v_status text;
begin
  select status into v_status from public.classes where id = '00000000-0000-0000-0000-000002770021';
  if v_status is distinct from 'in_progress' then
    raise exception 'FAIL A setup: one dog scored, one to run should be in_progress, got %', v_status;
  end if;
  update public.entries set result_status = 'withdrawn'
   where id = '00000000-0000-0000-0000-000002770132';
  select status into v_status from public.classes where id = '00000000-0000-0000-0000-000002770021';
  if v_status is distinct from 'completed' then
    raise exception 'FAIL A a withdrawn result left the class %, expected completed', v_status;
  end if;
  raise notice 'PASS A a withdrawn result is accounted for: the class completes';
end $$;

-- B. Clearing the score on a withdrawn-result dog is not a dog owed a run.
do $$
declare
  v_status text;
  v_source text;
begin
  -- Marked Complete by hand after the entries exist (an insert into a Complete
  -- class reopens it, which is not what this step tests).
  update public.classes set status = 'completed', status_source = 'manual'
   where id = '00000000-0000-0000-0000-000002770022';
  update public.entries set is_scored = false
   where id = '00000000-0000-0000-0000-000002770133';
  select status, status_source into v_status, v_source
    from public.classes where id = '00000000-0000-0000-0000-000002770022';
  if v_status is distinct from 'completed' or v_source is distinct from 'manual' then
    raise exception 'FAIL B the manual Complete class reopened (% / %)', v_status, v_source;
  end if;
  raise notice 'PASS B unscoring a withdrawn-result dog does not reopen a manual Complete class';

  -- B2. Clearing the Withdrawn result itself puts the dog back in line: the
  -- class reopens, as a score reset does (MYK9-1086).
  update public.entries set result_status = 'pending'
   where id = '00000000-0000-0000-0000-000002770133';
  select status_source into v_source
    from public.classes where id = '00000000-0000-0000-0000-000002770022';
  if v_source is distinct from 'derived' then
    raise exception 'FAIL B2 clearing a withdrawn result left the class %', v_source;
  end if;
  select status into v_status
    from public.classes where id = '00000000-0000-0000-0000-000002770022';
  if v_status is not distinct from 'completed' then
    raise exception 'FAIL B2 the class is still completed with a dog owed a run';
  end if;
  raise notice 'PASS B2 clearing a withdrawn result reopens a manual Complete class (status=%)', v_status;
end $$;

-- B3. The same edge for every unscored settling result (one rule,
-- private.entry_is_accounted): clearing Absent, Excused or Disqualified also
-- puts the dog back in line and reopens a class completed by hand.
do $$
declare
  v_result text;
  v_source text;
begin
  foreach v_result in array array['absent', 'excused', 'disqualified'] loop
    update public.entries set is_scored = false, result_status = v_result
     where id = '00000000-0000-0000-0000-000002770133';
    update public.classes set status = 'completed', status_source = 'manual'
     where id = '00000000-0000-0000-0000-000002770022';
    update public.entries set result_status = 'pending'
     where id = '00000000-0000-0000-0000-000002770133';
    select status_source into v_source
      from public.classes where id = '00000000-0000-0000-0000-000002770022';
    if v_source is distinct from 'derived' then
      raise exception 'FAIL B3 clearing a % result left the class %', v_result, v_source;
    end if;
  end loop;
  -- Control: moving between two settling results is not a dog owed a run.
  update public.entries set result_status = 'absent'
   where id = '00000000-0000-0000-0000-000002770133';
  update public.classes set status = 'completed', status_source = 'manual'
   where id = '00000000-0000-0000-0000-000002770022';
  update public.entries set result_status = 'withdrawn'
   where id = '00000000-0000-0000-0000-000002770133';
  select status_source into v_source
    from public.classes where id = '00000000-0000-0000-0000-000002770022';
  if v_source is distinct from 'manual' then
    raise exception 'FAIL B3 control: absent -> withdrawn reopened the class (%)', v_source;
  end if;
  raise notice 'PASS B3 clearing any settling result reopens; settled -> settled does not';
end $$;

-- E. The one statement of "accounted for", and its access.
do $$
begin
  if not private.entry_is_accounted(true, 'pending')
     or not private.entry_is_accounted(false, 'withdrawn')
     or not private.entry_is_accounted(null, 'disqualified')
     or private.entry_is_accounted(false, 'pending')
     or private.entry_is_accounted(null, null)
     or private.entry_is_accounted(false, 'qualified') then
    raise exception 'FAIL E entry_is_accounted truth table';
  end if;
  if has_function_privilege('anon', 'private.entry_is_accounted(boolean, text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'private.entry_is_accounted(boolean, text)', 'EXECUTE') then
    raise exception 'FAIL E entry_is_accounted must be executable by authenticated (the entry views) and not by anon';
  end if;
  raise notice 'PASS E entry_is_accounted: truth table and grants';
end $$;

-- C. The running line's one SQL verdict.
do $$
begin
  if private.run_order_line_state('confirmed', 'checked-in', 'withdrawn', false, false, false) is not null then
    raise exception 'FAIL C a withdrawn result is still in line';
  end if;
  if private.run_order_line_state('confirmed', 'checked-in', 'withdrawn', false, true, false) is not null then
    raise exception 'FAIL C a withdrawn result flagged in the ring is still in line';
  end if;
  if private.run_order_line_state('confirmed', 'checked-in', 'pending', false, false, false)
     is distinct from 'waiting' then
    raise exception 'FAIL C control: a pending result should be waiting';
  end if;
  raise notice 'PASS C a withdrawn result is out of the running line';
end $$;

-- D. The stale-class sweep, as the class's assigned judge.
update public.classes set status = 'in_progress'
 where id = '00000000-0000-0000-0000-000002770023';

create or replace function pg_temp.as_account(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_account(uuid) to authenticated;

create or replace function pg_temp.result_of(p_entry uuid) returns text language sql security definer as $$
  select result_status from public.entries where id = p_entry;
$$;
grant execute on function pg_temp.result_of(uuid) to authenticated;

set local role authenticated;
select pg_temp.as_account('00000000-0000-0000-0000-000002770101');

do $$
declare
  v_reply jsonb;
begin
  -- The client's set, as isRunnableEntry reads it: only 135.
  v_reply := public.ringside_complete_stale_class('00000000-0000-0000-0000-000002770023',
    array['00000000-0000-0000-0000-000002770135', '00000000-0000-0000-0000-000002770136']::uuid[]);
  if (v_reply ->> 'ok')::boolean is not false
     or v_reply -> 'current_entry_ids' is distinct from '["00000000-0000-0000-0000-000002770135"]'::jsonb then
    raise exception 'FAIL D a set naming the withdrawn-result dog should be refused with only 135: %', v_reply;
  end if;
  v_reply := public.ringside_complete_stale_class('00000000-0000-0000-0000-000002770023',
    array['00000000-0000-0000-0000-000002770135']::uuid[]);
  if (v_reply ->> 'ok')::boolean is not true or (v_reply ->> 'marked_count')::integer <> 1 then
    raise exception 'FAIL D the set without the withdrawn-result dog should match: %', v_reply;
  end if;
  if pg_temp.result_of('00000000-0000-0000-0000-000002770136') is distinct from 'withdrawn' then
    raise exception 'FAIL D the withdrawn-result dog was rewritten to %',
      pg_temp.result_of('00000000-0000-0000-0000-000002770136');
  end if;
  if pg_temp.result_of('00000000-0000-0000-0000-000002770135') is distinct from 'absent' then
    raise exception 'FAIL D the stale dog was not marked absent';
  end if;
  raise notice 'PASS D the stale set leaves a withdrawn-result dog out and keeps its result';
end $$;

rollback;
