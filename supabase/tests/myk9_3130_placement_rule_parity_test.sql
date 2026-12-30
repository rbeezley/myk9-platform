-- MYK9-3130: the placement rule the device runs when offline agrees with the server.
--
-- Behavioral test for recalculate_class_placements (20261230073700), run only in CI
-- (scripts/qa/run-behavioral-sql-tests.sh). The device's port is rankClass in
-- apps/myk9show/src/features/placements/placementRule.ts; its test
-- (placementRuleParity.test.ts) runs the same cases and fails when the fixture embedded below
-- differs from supabase/tests/fixtures/placement-rule/cases.json. Paste the file again to change it.
--
-- Each case is a class of its own: faults then time, exact ties, a recorded coin flip, a tie
-- below 4th, withdrawn, absent and deleted dogs, a Qualified at exactly max time, timed and
-- untimed disciplines, nationals points.
--
-- Fixtures roll back.

begin;

insert into public.clubs (id, name) values ('00000000-0000-0000-3130-000000000001', 'MYK9-3130 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-3130-000000000002', 'MYK9-3130 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-3130-000000000001', 'published');

alter table public.entries disable trigger trg_entries_require_dog_registration;
alter table public.entries disable trigger trg_entries_block_score_when_awaiting_registration;

do $$
declare
  v_cases jsonb := $fx${"_about":"MYK9-3130. One placement rule, two implementations: the device's rankClass (apps/myk9show/src/features/placements/placementRule.ts, run by placementRuleParity.test.ts) and the server's recalculate_class_placements (supabase/tests/myk9_3130_placement_rule_parity_test.sql, which embeds this file verbatim; placementRuleParity.test.ts fails when the two copies differ). Edit a case here and paste the file into the SQL test. Keys must be in ascending order: the rule's last sort key is the entry id, and the SQL test gives entry ids in file order. status is entries.result_status; time is seconds, null for none; tiebreak is the recorded coin flip order (1 won); checkIn and entryStatus are set only on a pulled or withdrawn dog. expected is [placement, tie] per key.","cases":[{"name":"fewest faults first, then the fastest time; absent, excused, withdrawn and deleted dogs are unplaced","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":1,"time":12},{"key":"b","status":"qualified","faults":0,"time":90},{"key":"c","status":"qualified","faults":1,"time":11},{"key":"d","status":"excused","faults":0,"time":0},{"key":"e","status":"absent","faults":0,"time":0},{"key":"f","status":"withdrawn","faults":0,"time":0},{"key":"g","status":"qualified","faults":0,"time":5,"deleted":true},{"key":"h","status":"nq","faults":0,"time":5}],"expected":{"a":[3,null],"b":[1,null],"c":[2,null],"d":[null,null],"e":[null,null],"f":[null,null],"g":[null,null],"h":[null,null]}},{"name":"a timed class never ranks a Qualified with no time; an untimed one does","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":0,"time":0},{"key":"b","status":"qualified","faults":0,"time":30},{"key":"c","status":"qualified","faults":0,"time":null}],"expected":{"a":[null,null],"b":[1,null],"c":[null,null]}},{"name":"an untimed class (Obedience, Rally) ranks a Qualified with no time","timed":false,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":2,"time":null},{"key":"b","status":"qualified","faults":0,"time":0},{"key":"c","status":"qualified","faults":1,"time":null}],"expected":{"a":[3,null],"b":[1,null],"c":[2,null]}},{"name":"a Qualified at exactly the time limit ranks by its time like any other","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":0,"time":180},{"key":"b","status":"qualified","faults":0,"time":179.99},{"key":"c","status":"qualified","faults":0,"time":180.01}],"expected":{"a":[2,null],"b":[1,null],"c":[3,null]}},{"name":"an exact tie for 1st with no coin flip is placed in order and marked unresolved","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":0,"time":20},{"key":"b","status":"qualified","faults":0,"time":20},{"key":"c","status":"qualified","faults":0,"time":30}],"expected":{"a":[1,"unresolved"],"b":[2,"unresolved"],"c":[3,null]}},{"name":"a recorded coin flip orders the tied dogs and clears the marker","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":0,"time":20,"tiebreak":2},{"key":"b","status":"qualified","faults":0,"time":20,"tiebreak":1},{"key":"c","status":"qualified","faults":0,"time":30}],"expected":{"a":[2,null],"b":[1,null],"c":[3,null]}},{"name":"a flip that covers only some of the tied dogs, or repeats a number, is still unresolved","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":0,"time":20,"tiebreak":1},{"key":"b","status":"qualified","faults":0,"time":20},{"key":"c","status":"qualified","faults":1,"time":10,"tiebreak":1},{"key":"d","status":"qualified","faults":1,"time":10,"tiebreak":1}],"expected":{"a":[1,"unresolved"],"b":[2,"unresolved"],"c":[3,"unresolved"],"d":[4,"unresolved"]}},{"name":"three dogs tied across 4th take 3rd, 4th and 5th by the flip order","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":0,"time":10},{"key":"b","status":"qualified","faults":0,"time":20},{"key":"c","status":"qualified","faults":0,"time":30,"tiebreak":3},{"key":"d","status":"qualified","faults":0,"time":30,"tiebreak":1},{"key":"e","status":"qualified","faults":0,"time":30,"tiebreak":2},{"key":"f","status":"qualified","faults":0,"time":40}],"expected":{"a":[1,null],"b":[2,null],"c":[5,null],"d":[3,null],"e":[4,null],"f":[6,null]}},{"name":"dogs tied below 4th share the rank and the next dog skips","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":0,"time":10},{"key":"b","status":"qualified","faults":0,"time":20},{"key":"c","status":"qualified","faults":0,"time":30},{"key":"d","status":"qualified","faults":0,"time":40},{"key":"e","status":"qualified","faults":0,"time":50},{"key":"f","status":"qualified","faults":0,"time":50},{"key":"g","status":"qualified","faults":0,"time":60}],"expected":{"a":[1,null],"b":[2,null],"c":[3,null],"d":[4,null],"e":[5,"shared"],"f":[5,"shared"],"g":[7,null]}},{"name":"at nationals the most points rank first, then the fastest time, and faults are ignored","timed":true,"nationals":true,"entries":[{"key":"a","status":"qualified","faults":0,"points":10,"time":30},{"key":"b","status":"qualified","faults":3,"points":12,"time":50},{"key":"c","status":"qualified","faults":0,"points":10,"time":20},{"key":"d","status":"qualified","faults":0,"points":null,"time":5}],"expected":{"a":[3,null],"b":[1,null],"c":[2,null],"d":[4,null]}},{"name":"a pulled or withdrawn dog that holds a score keeps its place but gets no placement","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":0,"time":10,"checkIn":"pulled"},{"key":"b","status":"qualified","faults":0,"time":20},{"key":"c","status":"qualified","faults":0,"time":30,"entryStatus":"scratched"},{"key":"d","status":"qualified","faults":0,"time":40},{"key":"e","status":"qualified","faults":0,"time":50,"entryStatus":"withdrawn"}],"expected":{"a":[null,null],"b":[2,null],"c":[null,null],"d":[4,null],"e":[null,null]}},{"name":"a held dog still counts in a tie, so its coin flip can be recorded","timed":true,"nationals":false,"entries":[{"key":"a","status":"qualified","faults":0,"time":10,"checkIn":"pulled"},{"key":"b","status":"qualified","faults":0,"time":10}],"expected":{"a":[null,"unresolved"],"b":[2,"unresolved"]}}]}$fx$::jsonb -> 'cases';
  v_case jsonb;
  v_entry jsonb;
  v_n integer := 0;
  v_i integer;
  v_trial uuid;
  v_class uuid;
  v_dog uuid;
  v_id uuid;
  v_nationals boolean;
  v_expected jsonb;
  v_checked integer := 0;
begin
  for v_case in select * from jsonb_array_elements(v_cases)
  loop
    v_n := v_n + 1;
    v_trial := ('00000000-0000-0000-3131-' || lpad(v_n::text, 12, '0'))::uuid;
    v_class := ('00000000-0000-0000-3132-' || lpad(v_n::text, 12, '0'))::uuid;
    v_nationals := (v_case ->> 'nationals')::boolean;
    insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
      (v_trial, '00000000-0000-0000-3130-000000000002', 'MYK9-3130 Trial ' || v_n, current_date, 'AKC',
       case when (v_case ->> 'timed')::boolean then 'Scent Work' else 'Obedience' end);
    insert into public.classes (id, trial_id, name, status, element, level, section) values
      (v_class, v_trial, 'MYK9-3130 Class ' || v_n, 'in_progress', 'Container', 'Novice', 'A');

    v_i := 0;
    for v_entry in select * from jsonb_array_elements(v_case -> 'entries')
    loop
      v_i := v_i + 1;
      v_dog := ('00000000-0000-0000-3133-' || lpad((v_n * 100 + v_i)::text, 12, '0'))::uuid;
      v_id := ('00000000-0000-0000-3130-' || lpad((v_n * 100 + v_i + 1000)::text, 12, '0'))::uuid;
      insert into public.dogs (id, name, call_name, breed)
        values (v_dog, 'MYK9-3130 Dog ' || v_n || '-' || v_i, 'Dog', 'Beagle');
      insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order,
                                  check_in_status, is_scored, result_status, total_faults, points_earned,
                                  search_time_seconds, deleted_at)
      values (v_id, v_dog, v_class, '00000000-0000-0000-3130-000000000002', v_trial, coalesce(v_entry ->> 'entryStatus', 'confirmed'),
              (v_n * 100 + v_i)::text, v_i, coalesce(v_entry ->> 'checkIn', 'completed'), true, v_entry ->> 'status',
              (v_entry ->> 'faults')::integer, (v_entry ->> 'points')::integer,
              (v_entry ->> 'time')::numeric,
              case when coalesce((v_entry ->> 'deleted')::boolean, false) then now() end);
    end loop;

    -- The coin flip is written after the inserts: an insert trigger clears recorded flips
    -- whenever ranking inputs arrive (entries_clear_stale_results_verified_insert).
    v_i := 0;
    for v_entry in select * from jsonb_array_elements(v_case -> 'entries')
    loop
      v_i := v_i + 1;
      if v_entry ? 'tiebreak' then
        update public.entries
           set placement_tiebreak = (v_entry ->> 'tiebreak')::smallint
         where id = ('00000000-0000-0000-3130-' || lpad((v_n * 100 + v_i + 1000)::text, 12, '0'))::uuid;
      end if;
    end loop;

    perform public.recalculate_class_placements(array[v_class], v_nationals);

    v_i := 0;
    for v_entry in select * from jsonb_array_elements(v_case -> 'entries')
    loop
      v_i := v_i + 1;
      v_id := ('00000000-0000-0000-3130-' || lpad((v_n * 100 + v_i + 1000)::text, 12, '0'))::uuid;
      v_expected := v_case -> 'expected' -> (v_entry ->> 'key');
      if (select e.final_placement from public.entries e where e.id = v_id)
           is distinct from (v_expected ->> 0)::integer
         or (select e.placement_tie from public.entries e where e.id = v_id)
           is distinct from (v_expected ->> 1) then
        raise exception 'FAIL case "%" dog %: server placed % tie %, fixture says %',
          v_case ->> 'name', v_entry ->> 'key',
          (select e.final_placement from public.entries e where e.id = v_id),
          (select e.placement_tie from public.entries e where e.id = v_id), v_expected;
      end if;
      v_checked := v_checked + 1;
    end loop;
  end loop;
  raise notice 'PASS the server ranks all % dogs of % cases as the shared placement fixture says', v_checked, v_n;
end $$;

-- MYK9-3790: pulling a scored dog holds its ribbon and putting it back releases it, through the
-- entries trigger alone (no direct recalculate call), and the dog behind never moves.
do $$
declare
  v_trial uuid := '00000000-0000-0000-3139-000000000001';
  v_class uuid := '00000000-0000-0000-3139-000000000002';
  v_first uuid := '00000000-0000-0000-3139-000000000011';
  v_second uuid := '00000000-0000-0000-3139-000000000012';
  v_id uuid;
  v_i integer := 0;

  v_places text;
begin
  insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
    (v_trial, '00000000-0000-0000-3130-000000000002', 'MYK9-3790 Trial', current_date, 'AKC', 'Scent Work');
  insert into public.classes (id, trial_id, name, status, element, level, section) values
    (v_class, v_trial, 'MYK9-3790 Class', 'in_progress', 'Container', 'Novice', 'A');
  foreach v_id in array array[v_first, v_second]
  loop
    v_i := v_i + 1;
    insert into public.dogs (id, name, call_name, breed)
      values (('00000000-0000-0000-3139-00000000002' || v_i)::uuid, 'MYK9-3790 Dog ' || v_i, 'Dog', 'Beagle');
    insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order,
                                check_in_status, is_scored, result_status, total_faults, search_time_seconds)
    values (v_id, ('00000000-0000-0000-3139-00000000002' || v_i)::uuid, v_class,
            '00000000-0000-0000-3130-000000000002', v_trial, 'confirmed', (3790 + v_i)::text, v_i,
            'completed', true, 'qualified', 0, 10 * v_i);
  end loop;

  select string_agg(coalesce(final_placement::text, '-'), ',' order by id) into v_places
    from public.entries where class_id = v_class;
  if v_places is distinct from '1,2' then
    raise exception 'FAIL MYK9-3790 setup: expected 1,2, got %', v_places;
  end if;

  update public.entries set check_in_status = 'pulled' where id = v_first;
  select string_agg(coalesce(final_placement::text, '-'), ',' order by id) into v_places
    from public.entries where class_id = v_class;
  if v_places is distinct from '-,2' then
    raise exception 'FAIL MYK9-3790 pull: expected -,2, got %', v_places;
  end if;

  update public.entries set check_in_status = 'completed' where id = v_first;
  select string_agg(coalesce(final_placement::text, '-'), ',' order by id) into v_places
    from public.entries where class_id = v_class;
  if v_places is distinct from '1,2' then
    raise exception 'FAIL MYK9-3790 put back: expected 1,2, got %', v_places;
  end if;
  raise notice 'PASS a pulled, scored dog holds its ribbon and gets it back';

  -- An exact tie: the held dog stays in it, or the coin flip could not be recorded.
  update public.entries set search_time_seconds = 10 where id = v_second;
  update public.entries set check_in_status = 'pulled' where id = v_first;
  select string_agg(coalesce(final_placement::text, '-') || ':' || coalesce(placement_tie, '-'), ',' order by id)
    into v_places from public.entries where class_id = v_class;
  if v_places !~ '^-:unresolved,[12]:unresolved$' then
    raise exception 'FAIL MYK9-3790 held tie: got %', v_places;
  end if;

  -- Reopened and completed again by hand: only the class row is written, so the tie must
  -- still be whole, held dog included.
  update public.classes set status = 'in_progress', status_source = 'manual' where id = v_class;
  update public.classes set status = 'completed' where id = v_class;
  if (select count(*) from public.entries
       where class_id = v_class and placement_tie = 'unresolved') <> 2 then
    raise exception 'FAIL MYK9-3790 recomplete: the tie lost a dog';
  end if;
  update public.classes set status_source = 'derived' where id = v_class;

  -- Reopened by scoring (the other dog's score is reset): the held dog is in no tie any more.
  update public.entries set is_scored = false, result_status = 'pending', search_time_seconds = 0
   where id = v_second;
  if exists (select 1 from public.entries where class_id = v_class and placement_tie is not null) then
    raise exception 'FAIL MYK9-3790 score reset: a dog kept its tie marker';
  end if;
  update public.entries set is_scored = true, result_status = 'qualified', search_time_seconds = 10
   where id = v_second;

  -- Completed by hand with a dog still to run: the class rollup does not rank it,
  -- so pulling and putting back rank it themselves.
  update public.entries set check_in_status = 'completed', search_time_seconds = 20 where id = v_second;
  update public.entries set check_in_status = 'completed' where id = v_first;
  insert into public.dogs (id, name, call_name, breed)
    values ('00000000-0000-0000-3139-000000000023', 'MYK9-3790 Dog 3', 'Dog', 'Beagle');
  insert into public.entries (dog_id, class_id, show_id, trial_id, entry_status, armband, run_order)
    values ('00000000-0000-0000-3139-000000000023', v_class,
            '00000000-0000-0000-3130-000000000002', v_trial, 'confirmed', '3793', 3);
  update public.classes set status = 'completed', status_source = 'manual' where id = v_class;
  update public.entries set check_in_status = 'pulled' where id = v_first;
  if exists (select 1 from public.entries where id = v_first and final_placement is not null) then
    raise exception 'FAIL MYK9-3790 manual class: the pulled dog kept its ribbon';
  end if;
  update public.entries set check_in_status = 'completed' where id = v_first;
  select string_agg(coalesce(final_placement::text, '-'), ',' order by id) into v_places
    from public.entries where class_id = v_class and is_scored;
  if v_places is distinct from '1,2' then
    raise exception 'FAIL MYK9-3790 manual class put back: expected 1,2, got %', v_places;
  end if;
  raise notice 'PASS a held dog stays in its tie and never keeps a ribbon';
end $$;

alter table public.entries enable trigger trg_entries_require_dog_registration;
alter table public.entries enable trigger trg_entries_block_score_when_awaiting_registration;

rollback;
