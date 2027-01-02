-- MYK9-3438: a judge assignment's show must match its class and trial.
--
--   A. the table refuses another show's class or trial, on insert and on update, and still
--      accepts the show's own
--   B. with a mismatched row already stored, no class-based check treats it as an assignment
--   C. the correctly assigned judge still writes the class and its entries
--   D. no entry can be linked across shows, by a write or by a move, and a judge passcode refreshes only
--      that judge's classes
--   E. each of the four writers takes its own mode of the move lock, checked on its own
--
-- Fixtures roll back. Runs only in CI.

begin;

insert into public.people (id, first_name, last_name, auth_user_id) values
  ('00000000-0000-0000-0000-000003438011', 'Sara', 'SecretaryA', '00000000-0000-0000-0000-000003438101'),
  ('00000000-0000-0000-0000-000003438012', 'Judy', 'JudgeB', '00000000-0000-0000-0000-000003438102'),
  ('00000000-0000-0000-0000-000003438013', 'Plain', 'Owner', '00000000-0000-0000-0000-000003438103');

insert into public.clubs (id, name) values
  ('00000000-0000-0000-0000-000003438021', 'MYK9-3438 Club A'),
  ('00000000-0000-0000-0000-000003438022', 'MYK9-3438 Club B');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;
insert into public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
select '00000000-0000-0000-0000-000003438011', r.id, '00000000-0000-0000-0000-000003438021',
       true, '00000000-0000-0000-0000-000003438101'
  from public.roles r where r.name = 'secretary';

insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000003438031', 'MYK9-3438 Show A', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003438021', 'published'),
  ('00000000-0000-0000-0000-000003438032', 'MYK9-3438 Show B', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003438022', 'published');
insert into public.trials (id, show_id, name, date) values
  ('00000000-0000-0000-0000-000003438041', '00000000-0000-0000-0000-000003438031', 'Trial A', current_date),
  ('00000000-0000-0000-0000-000003438042', '00000000-0000-0000-0000-000003438032', 'Trial B', current_date);
insert into public.classes (id, trial_id, name, status, num_hides) values
  ('00000000-0000-0000-0000-000003438051', '00000000-0000-0000-0000-000003438041', 'A Container', 'upcoming', 1),
  ('00000000-0000-0000-0000-000003438052', '00000000-0000-0000-0000-000003438042', 'B Interior', 'upcoming', 3);

insert into public.dogs (id, name, call_name, breed, owner_id) values
  ('00000000-0000-0000-0000-000003438061', 'Dog', 'Dog', 'Beagle', '00000000-0000-0000-0000-000003438013');
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
values ('00000000-0000-0000-0000-000003438061', 'AKC (American Kennel Club)', 'SR34380001', true);
insert into public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, payment_status, entry_fee
) values
  ('00000000-0000-0000-0000-000003438071', '00000000-0000-0000-0000-000003438061',
   '00000000-0000-0000-0000-000003438052', '00000000-0000-0000-0000-000003438032',
   '00000000-0000-0000-0000-000003438042', '00000000-0000-0000-0000-000003438013',
   'confirmed', 'paid', 25);

create or replace function pg_temp.as_account(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
-- Runs one statement and returns 'ok' or its SQLSTATE.
create or replace function pg_temp.attempt(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;
create or replace function pg_temp.expect(p_label text, p_sql text, p_state text)
returns void language plpgsql as $$
declare
  v_state text := pg_temp.attempt(p_sql);
begin
  if v_state is distinct from p_state then
    raise exception 'FAIL %: expected %, got %', p_label, p_state, v_state;
  end if;
  raise notice 'PASS %', p_label;
end;
$$;
grant execute on function pg_temp.as_account(uuid) to authenticated;
grant execute on function pg_temp.attempt(text) to authenticated;
grant execute on function pg_temp.expect(text, text, text) to authenticated;

-- ===========================================================================
-- A. The table refuses a mismatched row.
-- ===========================================================================
set local role authenticated;
select pg_temp.as_account('00000000-0000-0000-0000-000003438101');

select pg_temp.expect('A.1 another show''s class is refused', $q$
  insert into public.judge_assignments (person_id, show_id, class_id, status) values
    ('00000000-0000-0000-0000-000003438011', '00000000-0000-0000-0000-000003438031',
     '00000000-0000-0000-0000-000003438052', 'invited')$q$, '23514');
select pg_temp.expect('A.2 another show''s trial is refused', $q$
  insert into public.judge_assignments (person_id, show_id, trial_id, status) values
    ('00000000-0000-0000-0000-000003438011', '00000000-0000-0000-0000-000003438031',
     '00000000-0000-0000-0000-000003438042', 'invited')$q$, '23514');
select pg_temp.expect('A.3 the show''s own class and trial are accepted', $q$
  insert into public.judge_assignments (id, person_id, show_id, trial_id, class_id, status) values
    ('00000000-0000-0000-0000-000003438081', '00000000-0000-0000-0000-000003438011',
     '00000000-0000-0000-0000-000003438031', '00000000-0000-0000-0000-000003438041',
     '00000000-0000-0000-0000-000003438051', 'invited')$q$, 'ok');
select pg_temp.expect('A.4 update to another show''s class is refused', $q$
  update public.judge_assignments set class_id = '00000000-0000-0000-0000-000003438052'
   where id = '00000000-0000-0000-0000-000003438081'$q$, '23514');
select pg_temp.expect('A.5 update to another show''s trial is refused', $q$
  update public.judge_assignments set trial_id = '00000000-0000-0000-0000-000003438042'
   where id = '00000000-0000-0000-0000-000003438081'$q$, '23514');

select pg_temp.expect('A.6 staff cannot store a row with no show', $q$
  insert into public.judge_assignments (person_id, show_id, class_id, status) values
    ('00000000-0000-0000-0000-000003438011', null,
     '00000000-0000-0000-0000-000003438052', 'invited')$q$, '42501');

reset role;
delete from public.judge_assignments where id = '00000000-0000-0000-0000-000003438081';

-- ===========================================================================
-- B. A row stored before the trigger grants nothing.
-- ===========================================================================
alter table public.judge_assignments disable trigger judge_assignments_require_same_show;
insert into public.judge_assignments (person_id, show_id, class_id, status) values
  ('00000000-0000-0000-0000-000003438011', '00000000-0000-0000-0000-000003438031',
   '00000000-0000-0000-0000-000003438052', 'invited');
alter table public.judge_assignments enable trigger judge_assignments_require_same_show;

select pg_temp.as_account('00000000-0000-0000-0000-000003438101');

do $$
begin
  if private.can_judge_score_show('00000000-0000-0000-0000-000003438032',
                                  '00000000-0000-0000-0000-000003438052') then
    raise exception 'FAIL B.1 class check accepted a mismatched assignment';
  end if;
  if private.can_judge_score_show('00000000-0000-0000-0000-000003438032') then
    raise exception 'FAIL B.2 show check accepted a mismatched assignment';
  end if;
  if public._ringside_judge_in_scope('00000000-0000-0000-0000-000003438052',
                                     '00000000-0000-0000-0000-000003438011') then
    raise exception 'FAIL B.3 passcode scope accepted a mismatched assignment';
  end if;
  if (select '00000000-0000-0000-0000-000003438052'::uuid = any(c.assigned_class_ids)
        from private.entry_results_caller_context() c) is distinct from false then
    raise exception 'FAIL B.4 results context lists a mismatched class';
  end if;
  raise notice 'PASS B.1-B.4';
end;
$$;

set local role authenticated;
select pg_temp.expect('B.5 ringside_update_entry refuses', $q$
  select public.ringside_update_entry('00000000-0000-0000-0000-000003438071',
    '{"is_scored": true, "result_status": "nq", "search_time_seconds": 42}'::jsonb, null)$q$, '42501');
select pg_temp.expect('B.6 ringside_update_class refuses', $q$
  select public.ringside_update_class('00000000-0000-0000-0000-000003438052',
    '{"start_time": "09:00"}'::jsonb, null)$q$, '42501');
select pg_temp.expect('B.7 ringside_complete_stale_class refuses', $q$
  select public.ringside_complete_stale_class('00000000-0000-0000-0000-000003438052', '{}'::uuid[])$q$,
  '42501');
select pg_temp.expect('B.8 refresh_class_scoring_state_authorized refuses', $q$
  select public.refresh_class_scoring_state_authorized('00000000-0000-0000-0000-000003438052')$q$,
  '42501');
do $$
begin
  if exists (select 1 from public.get_show_class_hide_counts('00000000-0000-0000-0000-000003438032')) then
    raise exception 'FAIL B.9 hide counts returned for a mismatched assignment';
  end if;
  if exists (select 1 from public.get_shows_class_hide_counts(
               array['00000000-0000-0000-0000-000003438032'::uuid])) then
    raise exception 'FAIL B.10 batched hide counts returned for a mismatched assignment';
  end if;
  raise notice 'PASS B.9-B.10';
end;
$$;
reset role;

-- ===========================================================================
-- C. The correctly assigned judge still works.
-- ===========================================================================
insert into public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at) values
  ('00000000-0000-0000-0000-000003438012', '00000000-0000-0000-0000-000003438032',
   '00000000-0000-0000-0000-000003438042', '00000000-0000-0000-0000-000003438052', 'confirmed', now());

set local role authenticated;
select pg_temp.as_account('00000000-0000-0000-0000-000003438102');
select pg_temp.expect('C.1 assigned judge scores an entry', $q$
  select public.ringside_update_entry('00000000-0000-0000-0000-000003438071',
    '{"is_scored": true, "result_status": "nq", "search_time_seconds": 42,
      "disqualification_reason": "Incorrect Call"}'::jsonb, null)$q$, 'ok');
select pg_temp.expect('C.2 assigned judge updates the class', $q$
  select public.ringside_update_class('00000000-0000-0000-0000-000003438052',
    '{"start_time": "09:00"}'::jsonb, null)$q$, 'ok');
do $$
begin
  if (select count(*) from public.get_show_class_hide_counts('00000000-0000-0000-0000-000003438032')) <> 1
     or (select count(*) from public.get_shows_class_hide_counts(
           array['00000000-0000-0000-0000-000003438032'::uuid])) <> 1 then
    raise exception 'FAIL C.6 the assigned judge lost the hide counts';
  end if;
  raise notice 'PASS C.6';
end;
$$;
select pg_temp.expect('C.3 assigned judge refreshes scoring state', $q$
  select public.refresh_class_scoring_state_authorized('00000000-0000-0000-0000-000003438052')$q$, 'ok');
reset role;

do $$
begin
  if (select result_status from public.entries where id = '00000000-0000-0000-0000-000003438071')
       is distinct from 'nq' then
    raise exception 'FAIL C.4 the judge''s score was not saved';
  end if;
  if (select '00000000-0000-0000-0000-000003438052'::uuid = any(c.assigned_class_ids)
        from private.entry_results_caller_context() c) is distinct from true then
    raise exception 'FAIL C.5 results context omits the judge''s class';
  end if;
  if private.can_judge_score_show('00000000-0000-0000-0000-000003438031',
                                  '00000000-0000-0000-0000-000003438052') then
    raise exception 'FAIL C.7 class check accepted a show the class is not in';
  end if;
  raise notice 'PASS C.4-C.5, C.7';
end;
$$;

-- The mismatched row also adds nothing to its holder's own scored-show count.
update public.dogs set co_owner_id = '00000000-0000-0000-0000-000003438011'
 where id = '00000000-0000-0000-0000-000003438061';
select pg_temp.as_account('00000000-0000-0000-0000-000003438101');
do $$
begin
  if (select scored_show_count from public.get_own_entitlement_context()) <> 0 then
    raise exception 'FAIL B.11 a mismatched assignment counted an unreleased result';
  end if;
  raise notice 'PASS B.11';
end;
$$;


-- ===========================================================================
-- D. No link across shows, and passcode scope on refresh.
-- ===========================================================================
insert into public.classes (id, trial_id, name, status) values
  ('00000000-0000-0000-0000-000003438053', '00000000-0000-0000-0000-000003438042', 'B Unassigned', 'upcoming');
insert into public.entries (id, show_id, payment_status) values
  ('00000000-0000-0000-0000-000003438072', '00000000-0000-0000-0000-000003438031', 'pending');
select pg_temp.expect('D.0 an entry cannot name another show''s class', $q$
  update public.entries set class_id = '00000000-0000-0000-0000-000003438052'
   where id = '00000000-0000-0000-0000-000003438072'$q$, '23514');
select pg_temp.expect('D.0b an entry cannot move to a show its class is not in', $q$
  update public.entries set show_id = '00000000-0000-0000-0000-000003438031'
   where id = '00000000-0000-0000-0000-000003438071'$q$, '23514');
-- Each thing a move could leave behind, alone, so no guard can hide another's absence.
insert into public.trials (id, show_id, name, date) values
  ('00000000-0000-0000-0000-000003438043', '00000000-0000-0000-0000-000003438032', 'Entry only', current_date),
  ('00000000-0000-0000-0000-000003438044', '00000000-0000-0000-0000-000003438032', 'Trial judge only', current_date),
  ('00000000-0000-0000-0000-000003438045', '00000000-0000-0000-0000-000003438032', 'Class judge only', current_date);
insert into public.classes (id, trial_id, name, status) values
  ('00000000-0000-0000-0000-000003438054', '00000000-0000-0000-0000-000003438043', 'Entry only', 'upcoming'),
  ('00000000-0000-0000-0000-000003438055', '00000000-0000-0000-0000-000003438045', 'Judge only', 'upcoming');
insert into public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, payment_status, entry_fee
) values
  ('00000000-0000-0000-0000-000003438073', '00000000-0000-0000-0000-000003438061',
   '00000000-0000-0000-0000-000003438054', '00000000-0000-0000-0000-000003438032',
   '00000000-0000-0000-0000-000003438043', '00000000-0000-0000-0000-000003438013',
   'confirmed', 'paid', 25);
insert into public.judge_assignments (person_id, show_id, trial_id, class_id, status) values
  ('00000000-0000-0000-0000-000003438012', '00000000-0000-0000-0000-000003438032',
   '00000000-0000-0000-0000-000003438044', null, 'confirmed'),
  ('00000000-0000-0000-0000-000003438012', '00000000-0000-0000-0000-000003438032',
   null, '00000000-0000-0000-0000-000003438055', 'confirmed');

select pg_temp.expect('D.0c a class with only an entry cannot move to another show', $q$
  update public.classes set trial_id = '00000000-0000-0000-0000-000003438041'
   where id = '00000000-0000-0000-0000-000003438054'$q$, '23514');
select pg_temp.expect('D.0d a class with only a judge cannot move to another show', $q$
  update public.classes set trial_id = '00000000-0000-0000-0000-000003438041'
   where id = '00000000-0000-0000-0000-000003438055'$q$, '23514');
select pg_temp.expect('D.0e a trial with only an entry cannot move to another show', $q$
  update public.trials set show_id = '00000000-0000-0000-0000-000003438031'
   where id = '00000000-0000-0000-0000-000003438043'$q$, '23514');
select pg_temp.expect('D.0f a trial with only a trial judge cannot move to another show', $q$
  update public.trials set show_id = '00000000-0000-0000-0000-000003438031'
   where id = '00000000-0000-0000-0000-000003438044'$q$, '23514');
select pg_temp.expect('D.0g a trial with only a class judge cannot move to another show', $q$
  update public.trials set show_id = '00000000-0000-0000-0000-000003438031'
   where id = '00000000-0000-0000-0000-000003438045'$q$, '23514');

-- Writers hold the move lock shared and movers hold it exclusive, both until commit.
create or replace function pg_temp.holds_move_lock(p_mode text) returns boolean language sql as $$
  select exists (
    select 1 from pg_locks l, hashtextextended('myk9.show_scope_move', 0) k
     where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.objsubid = 1
       and l.classid::bigint = ((k >> 32) & 4294967295)
       and l.objid::bigint = (k & 4294967295)
       and l.mode = p_mode);
$$;
do $$
begin
  if not pg_temp.holds_move_lock('ShareLock') then
    raise exception 'FAIL D.0h an entry or assignment write took no move lock';
  end if;
  if pg_temp.holds_move_lock('ExclusiveLock') then
    raise exception 'FAIL D.0h the exclusive move lock is held before any move succeeded';
  end if;
  raise notice 'PASS D.0h';
end;
$$;
select pg_temp.expect('D.0i a class with nothing attached can still move', $q$
  update public.classes set trial_id = '00000000-0000-0000-0000-000003438041'
   where id = '00000000-0000-0000-0000-000003438053'$q$, 'ok');
do $$
begin
  if not pg_temp.holds_move_lock('ExclusiveLock') then
    raise exception 'FAIL D.0j a class move took no move lock';
  end if;
  raise notice 'PASS D.0j';
end;
$$;
update public.classes set trial_id = '00000000-0000-0000-0000-000003438042'
 where id = '00000000-0000-0000-0000-000003438053';

create or replace function pg_temp.as_passcode(p_role text, p_person text, p_generation text)
returns void language sql as $$
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003438199', true),
         set_config('request.jwt.claims', jsonb_build_object(
           'sub', '00000000-0000-0000-0000-000003438199',
           'role', 'authenticated',
           'is_anonymous', true,
           'app_metadata', jsonb_strip_nulls(jsonb_build_object(
             'kind', 'ringside_passcode',
             'show_id', '00000000-0000-0000-0000-000003438032',
             'ringside_role', p_role,
             'ringside_person_id', p_person,
             'passcode_generation', p_generation)))::text, true);
$$;
grant execute on function pg_temp.as_passcode(text, text, text) to authenticated;

select set_config('myk9_3438.judge_gen', created_at::text, true) from public.show_passcodes
 where show_id = '00000000-0000-0000-0000-000003438032'
   and person_id = '00000000-0000-0000-0000-000003438012';

set local role authenticated;
select pg_temp.as_passcode('judge', '00000000-0000-0000-0000-000003438012',
                           current_setting('myk9_3438.judge_gen'));
select pg_temp.expect('D.1 judge passcode refreshes its own class', $q$
  select public.refresh_class_scoring_state_authorized('00000000-0000-0000-0000-000003438052')$q$, 'ok');
select pg_temp.expect('D.2 judge passcode is refused on another class', $q$
  select public.refresh_class_scoring_state_authorized('00000000-0000-0000-0000-000003438053')$q$,
  'RS403');
reset role;

rollback;

-- ===========================================================================
-- E. Each of the four writers takes the move lock in its own mode. D runs them in one
--    transaction, where a lock taken earlier hides a missing one. Here nothing in the
--    fixtures writes an entry or an assignment, and each path is rolled back to a
--    savepoint, which releases the lock it took.
-- ===========================================================================
begin;

insert into public.people (id, first_name, last_name) values
  ('00000000-0000-0000-0000-000003481011', 'Lock', 'Judge');
insert into public.clubs (id, name) values
  ('00000000-0000-0000-0000-000003481021', 'MYK9-3481 Club');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000003481031', 'MYK9-3481 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003481021', 'published'),
  ('00000000-0000-0000-0000-000003481032', 'MYK9-3481 Other Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003481021', 'published');
insert into public.trials (id, show_id, name, date) values
  ('00000000-0000-0000-0000-000003481041', '00000000-0000-0000-0000-000003481031', 'Trial', current_date),
  ('00000000-0000-0000-0000-000003481042', '00000000-0000-0000-0000-000003481031', 'Empty', current_date);
insert into public.classes (id, trial_id, name, status) values
  ('00000000-0000-0000-0000-000003481051', '00000000-0000-0000-0000-000003481041', 'Written', 'upcoming'),
  ('00000000-0000-0000-0000-000003481052', '00000000-0000-0000-0000-000003481041', 'Moved', 'upcoming');

-- The modes of the move lock this transaction holds, or 'none'.
create or replace function pg_temp.move_lock_modes() returns text language sql as $$
  select coalesce(string_agg(l.mode, ',' order by l.mode), 'none')
    from pg_locks l, hashtextextended('myk9.show_scope_move', 0) k
   where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.objsubid = 1
     and l.classid::bigint = ((k >> 32) & 4294967295)
     and l.objid::bigint = (k & 4294967295);
$$;
create or replace function pg_temp.expect_modes(p_label text, p_modes text)
returns void language plpgsql as $$
begin
  if pg_temp.move_lock_modes() is distinct from p_modes then
    raise exception 'FAIL %: expected move lock %, got %', p_label, p_modes, pg_temp.move_lock_modes();
  end if;
  raise notice 'PASS %', p_label;
end;
$$;

select pg_temp.expect_modes('E.0 the fixtures take no move lock', 'none');

savepoint writer;
insert into public.judge_assignments (person_id, show_id, class_id, status) values
  ('00000000-0000-0000-0000-000003481011', '00000000-0000-0000-0000-000003481031',
   '00000000-0000-0000-0000-000003481051', 'confirmed');
select pg_temp.expect_modes('E.1 a judge assignment write holds the lock shared', 'ShareLock');
rollback to savepoint writer;

savepoint writer;
insert into public.entries (id, show_id, class_id, payment_status) values
  ('00000000-0000-0000-0000-000003481071', '00000000-0000-0000-0000-000003481031',
   '00000000-0000-0000-0000-000003481051', 'pending');
select pg_temp.expect_modes('E.2 an entry write holds the lock shared', 'ShareLock');
rollback to savepoint writer;

savepoint writer;
update public.classes set trial_id = '00000000-0000-0000-0000-000003481042'
 where id = '00000000-0000-0000-0000-000003481052';
select pg_temp.expect_modes('E.3 a class move holds the lock exclusive', 'ExclusiveLock');
rollback to savepoint writer;

savepoint writer;
update public.trials set show_id = '00000000-0000-0000-0000-000003481032'
 where id = '00000000-0000-0000-0000-000003481042';
select pg_temp.expect_modes('E.4 a trial move holds the lock exclusive', 'ExclusiveLock');
rollback to savepoint writer;

select pg_temp.expect_modes('E.5 each path released its lock', 'none');

rollback;
