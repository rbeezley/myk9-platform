-- MYK9-2017: a judge's device reports a refused score; Show Desk lists it for the secretary.
--
-- Behavioral test for 20261206231300_myk9_2017_refused_scores_on_show_desk.sql, run only in CI
-- (scripts/qa/run-behavioral-sql-tests.sh).
--
--   A. anon is refused by all three functions, and no client role reads the table directly
--   B. a signed-in caller with no role at the show cannot report or list; a passcode for another
--      show cannot report; bad arguments are refused
--   C. a judge passcode reports: show, class and reporter come from the server, only scoring
--      columns are kept, the same change twice is one row
--   D. a manager lists the newest open report per dog, with the dog, class and judge's name
--   E. a score a person saves for the dog after the report closes it; a 'system' row, or a
--      person's run-order change (audited, but not a score), does not
--   F. only a manager marks a report handled, and that closes the older reports for the dog too
--
-- Fixtures roll back.

begin;

insert into public.people (id, first_name, last_name, auth_user_id) values
  ('00000000-0000-0000-0000-000002017011', 'Mgr', 'Admin', '00000000-0000-0000-0000-000002017101'),
  ('00000000-0000-0000-0000-000002017013', 'No', 'Role', '00000000-0000-0000-0000-000002017103');
insert into public.user_roles (user_id, role_id, is_active, auth_user_id)
select '00000000-0000-0000-0000-000002017011', r.id, true, '00000000-0000-0000-0000-000002017101'
  from public.roles r where r.name = 'site_admin';

insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000002017020', 'MYK9-2017 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000002017021', 'MYK9-2017 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002017020', 'published'),
  ('00000000-0000-0000-0000-000002017029', 'MYK9-2017 Other Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002017020', 'published');
insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
  ('00000000-0000-0000-0000-000002017022', '00000000-0000-0000-0000-000002017021',
   'MYK9-2017 Trial', current_date, 'AKC', 'Scent Work');
insert into public.classes (id, trial_id, name, status, element, level, section, num_areas) values
  ('00000000-0000-0000-0000-000002017031', '00000000-0000-0000-0000-000002017022',
   'Container Novice A', 'in_progress', 'Container', 'Novice', 'A', 1);

insert into public.people (id, first_name, last_name)
values ('00000000-0000-0000-0000-000002017012', 'Pat', 'Donovan');
insert into public.judge_assignments (person_id, show_id, class_id, status, confirmed_at)
values ('00000000-0000-0000-0000-000002017012', '00000000-0000-0000-0000-000002017021',
        '00000000-0000-0000-0000-000002017031', 'confirmed', now());
update public.show_passcodes set created_at = '2026-12-06T00:00:00Z'
 where show_id = '00000000-0000-0000-0000-000002017021'
   and person_id = '00000000-0000-0000-0000-000002017012';

insert into public.dogs (id, name, call_name, breed) values
  ('00000000-0000-0000-0000-000002017051', 'MYK9-2017 Dog 1', 'Willow', 'Beagle'),
  ('00000000-0000-0000-0000-000002017052', 'MYK9-2017 Dog 2', 'Scout', 'Beagle'),
  ('00000000-0000-0000-0000-000002017053', 'MYK9-2017 Dog 3', 'Juniper', 'Beagle');

insert into public.dog_registrations (id, dog_id, organization, registration_number, is_primary)
select ('00000000-0000-0000-0000-0000020170' || n::text)::uuid,
       ('00000000-0000-0000-0000-0000020170' || (n - 10)::text)::uuid, 'AKC', 'SR2017' || n, true
  from generate_series(61, 63) as n;

alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000002017041', '00000000-0000-0000-0000-000002017051', '00000000-0000-0000-0000-000002017031',
   '00000000-0000-0000-0000-000002017021', '00000000-0000-0000-0000-000002017022', 'confirmed', '101', 1, 'checked-in'),
  ('00000000-0000-0000-0000-000002017042', '00000000-0000-0000-0000-000002017052', '00000000-0000-0000-0000-000002017031',
   '00000000-0000-0000-0000-000002017021', '00000000-0000-0000-0000-000002017022', 'confirmed', '102', 2, 'checked-in'),
  ('00000000-0000-0000-0000-000002017043', '00000000-0000-0000-0000-000002017053', '00000000-0000-0000-0000-000002017031',
   '00000000-0000-0000-0000-000002017021', '00000000-0000-0000-0000-000002017022', 'confirmed', '103', 3, 'checked-in');
alter table public.entries enable trigger trg_entries_require_dog_registration;

create or replace function pg_temp.as_account(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create or replace function pg_temp.as_passcode(p_show uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002017199', true),
         set_config('request.jwt.claims', jsonb_build_object(
           'sub', '00000000-0000-0000-0000-000002017199',
           'role', 'authenticated',
           'is_anonymous', true,
           'app_metadata', jsonb_build_object(
             'kind', 'ringside_passcode', 'show_id', p_show, 'ringside_role', 'judge',
             'ringside_person_id', '00000000-0000-0000-0000-000002017012',
             'passcode_generation', '2026-12-06T00:00:00Z'))::text, true);
$$;
grant execute on function pg_temp.as_account(uuid) to anon, authenticated;
grant execute on function pg_temp.as_passcode(uuid) to anon, authenticated;

-- A. anon
set local role anon;
do $$
begin
  begin
    perform public.report_refused_score('m-anon', '00000000-0000-0000-0000-000002017041', '{}'::jsonb);
    raise exception 'FAIL MYK9-2017 A: anon reported a refused score';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.list_open_refused_scores('00000000-0000-0000-0000-000002017021');
    raise exception 'FAIL MYK9-2017 A: anon listed refused scores';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mark_refused_score_handled('00000000-0000-0000-0000-000002017999');
    raise exception 'FAIL MYK9-2017 A: anon marked a report handled';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.ringside_refused_scores;
    raise exception 'FAIL MYK9-2017 A: anon read the table';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS MYK9-2017 A: anon is refused';
end;
$$;
reset role;

-- B. no role at the show; another show's passcode; bad arguments
select pg_temp.as_account('00000000-0000-0000-0000-000002017103');
set local role authenticated;
do $$
begin
  begin
    perform public.report_refused_score('m-nobody', '00000000-0000-0000-0000-000002017041',
      '{"is_scored": true}'::jsonb);
    raise exception 'FAIL MYK9-2017 B: a caller with no role reported';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.list_open_refused_scores('00000000-0000-0000-0000-000002017021');
    raise exception 'FAIL MYK9-2017 B: a caller with no role listed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.ringside_refused_scores;
    raise exception 'FAIL MYK9-2017 B: authenticated read the table directly';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS MYK9-2017 B: no role at the show is refused';
end;
$$;
reset role;

select pg_temp.as_passcode('00000000-0000-0000-0000-000002017029');
set local role authenticated;
do $$
begin
  begin
    perform public.report_refused_score('m-other', '00000000-0000-0000-0000-000002017041',
      '{"is_scored": true}'::jsonb);
    raise exception 'FAIL MYK9-2017 B: another show''s passcode reported';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS MYK9-2017 B: another show''s passcode is refused';
end;
$$;
reset role;

-- C. the judge's device reports
select pg_temp.as_passcode('00000000-0000-0000-0000-000002017021');
set local role authenticated;
do $$
declare
  v text;
begin
  begin
    perform public.report_refused_score('m-bad', '00000000-0000-0000-0000-000002017041',
      '{"is_scored": true}'::jsonb, null, 'nonsense');
    raise exception 'FAIL MYK9-2017 C: an unknown failure kind was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.report_refused_score('', '00000000-0000-0000-0000-000002017041',
      '{"is_scored": true}'::jsonb);
    raise exception 'FAIL MYK9-2017 C: an empty change id was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.report_refused_score('m-array', '00000000-0000-0000-0000-000002017041',
      '[1]'::jsonb);
    raise exception 'FAIL MYK9-2017 C: an array of values was accepted';
  exception when invalid_parameter_value then null;
  end;

  v := public.report_refused_score('m-1', '00000000-0000-0000-0000-000002017041',
    '{"is_scored": true, "result_status": "qualified", "search_time_seconds": 0,
      "check_in_status": "checked-in", "show_id": "00000000-0000-0000-0000-000002017029"}'::jsonb,
    'A Qualified needs a time.', 'permanent');
  if v <> 'reported' then raise exception 'FAIL MYK9-2017 C: first report answered %', v; end if;
  v := public.report_refused_score('m-1', '00000000-0000-0000-0000-000002017041',
    '{"is_scored": true}'::jsonb);
  if v <> 'already_reported' then raise exception 'FAIL MYK9-2017 C: repeat answered %', v; end if;
  v := public.report_refused_score('m-2', '00000000-0000-0000-0000-000002017042',
    '{"is_scored": true, "result_status": "nq"}'::jsonb, 'This class was cancelled.', 'permanent');
  v := public.report_refused_score('m-3', '00000000-0000-0000-0000-000002017043',
    '{"is_scored": true, "result_status": "nq"}'::jsonb, null, 'max-retries');
  raise notice 'PASS MYK9-2017 C: the judge''s device reports';
end;
$$;
reset role;

do $$
declare
  r record;
begin
  select * into r from public.ringside_refused_scores where mutation_id = 'm-1';
  if r.show_id <> '00000000-0000-0000-0000-000002017021'
     or r.class_id <> '00000000-0000-0000-0000-000002017031' then
    raise exception 'FAIL MYK9-2017 C: show or class not taken from the entry';
  end if;
  if r.fields <> '{"is_scored": true, "result_status": "qualified", "search_time_seconds": 0}'::jsonb then
    raise exception 'FAIL MYK9-2017 C: non-score fields kept: %', r.fields;
  end if;
  if r.reporter_role <> 'judge' or r.reporter_person_id <> '00000000-0000-0000-0000-000002017012' then
    raise exception 'FAIL MYK9-2017 C: reporter not resolved from the claim';
  end if;
  if (select count(*) from public.ringside_refused_scores where mutation_id = 'm-1') <> 1 then
    raise exception 'FAIL MYK9-2017 C: the same change made two rows';
  end if;
  raise notice 'PASS MYK9-2017 C: the server resolves show, class, reporter and fields';
end;
$$;

-- Reports were "made" an hour ago; one transaction would otherwise stamp every row at one now().
update public.ringside_refused_scores set reported_at = now() - interval '1 hour';

-- A newer refused version for dog 1.
select pg_temp.as_passcode('00000000-0000-0000-0000-000002017021');
set local role authenticated;
select public.report_refused_score('m-1b', '00000000-0000-0000-0000-000002017041',
  '{"is_scored": true, "result_status": "nq"}'::jsonb, 'A Qualified needs a time.', 'permanent');
reset role;
update public.ringside_refused_scores set reported_at = now() - interval '30 minutes'
 where mutation_id = 'm-1b';

-- E. after the reports: the judge's Try again lands for dog 2 (a person's score), and a 'system'
-- audit row (a placement recalculation) lands for dog 3.
select pg_temp.as_passcode('00000000-0000-0000-0000-000002017021');
set local role authenticated;
select public.ringside_update_entry('00000000-0000-0000-0000-000002017042',
  '{"is_scored": true, "result_status": "nq"}'::jsonb, null, null);
-- A steward-style run-order change for dog 3 is audited too, but it is not a score.
select public.ringside_update_entry('00000000-0000-0000-0000-000002017043',
  '{"run_order": 9}'::jsonb, null, null);
reset role;
do $$
begin
  if not exists (select 1 from public.entry_score_audit
                  where entry_id = '00000000-0000-0000-0000-000002017043'
                    and actor_tier <> 'system' and changes ? 'run_order') then
    raise exception 'FAIL MYK9-2017 E: fixture: the run-order write was not audited';
  end if;
end;
$$;
insert into public.entry_score_audit (entry_id, class_id, show_id, changes, actor_tier)
values ('00000000-0000-0000-0000-000002017043', '00000000-0000-0000-0000-000002017031',
        '00000000-0000-0000-0000-000002017021', '{}'::jsonb, 'system');

-- D. the manager's list
select pg_temp.as_account('00000000-0000-0000-0000-000002017101');
set local role authenticated;
do $$
declare
  r record;
  n integer;
begin
  select count(*) into n from public.list_open_refused_scores('00000000-0000-0000-0000-000002017021');
  if n <> 2 then raise exception 'FAIL MYK9-2017 D/E: expected 2 open dogs, got %', n; end if;

  select * into r from public.list_open_refused_scores('00000000-0000-0000-0000-000002017021')
   where entry_id = '00000000-0000-0000-0000-000002017041';
  if r.fields ->> 'result_status' <> 'nq' then
    raise exception 'FAIL MYK9-2017 D: not the newest report for the dog';
  end if;
  if r.armband <> '101' or r.dog_call_name <> 'Willow' or r.class_name <> 'Container Novice A'
     or r.reporter_name <> 'Pat Donovan' or r.reporter_role <> 'judge' then
    raise exception 'FAIL MYK9-2017 D: row details wrong: %', row_to_json(r);
  end if;
  if exists (select 1 from public.list_open_refused_scores('00000000-0000-0000-0000-000002017021')
              where entry_id = '00000000-0000-0000-0000-000002017042') then
    raise exception 'FAIL MYK9-2017 E: a score saved after the report did not close it';
  end if;
  if not exists (select 1 from public.list_open_refused_scores('00000000-0000-0000-0000-000002017021')
                  where entry_id = '00000000-0000-0000-0000-000002017043') then
    raise exception 'FAIL MYK9-2017 E: a system recalculation or a run-order change closed a report';
  end if;
  raise notice 'PASS MYK9-2017 D/E: the newest open report per dog, closed by a later score';
end;
$$;
reset role;

-- F. marking handled
select pg_temp.as_passcode('00000000-0000-0000-0000-000002017021');
set local role authenticated;
do $$
begin
  begin
    perform public.mark_refused_score_handled(
      (select id from public.list_open_refused_scores('00000000-0000-0000-0000-000002017021') limit 1));
    raise exception 'FAIL MYK9-2017 F: a judge listed or marked a report';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS MYK9-2017 F: a judge cannot mark a report handled';
end;
$$;
reset role;

select pg_temp.as_account('00000000-0000-0000-0000-000002017101');
set local role authenticated;
do $$
declare
  v_id uuid;
  n integer;
begin
  select id into v_id from public.list_open_refused_scores('00000000-0000-0000-0000-000002017021')
   where entry_id = '00000000-0000-0000-0000-000002017041';
  n := public.mark_refused_score_handled(v_id);
  if n <> 2 then raise exception 'FAIL MYK9-2017 F: expected both reports for dog 1 closed, got %', n; end if;
  if exists (select 1 from public.list_open_refused_scores('00000000-0000-0000-0000-000002017021')
              where entry_id = '00000000-0000-0000-0000-000002017041') then
    raise exception 'FAIL MYK9-2017 F: a handled dog is still listed';
  end if;
  raise notice 'PASS MYK9-2017 F: a manager marks a dog handled';
end;
$$;
reset role;

rollback;
