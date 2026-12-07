-- MYK9-2333: behavioral test for 20261206224300_myk9_2333_volunteer_rows_same_show.sql.
--
-- Fixtures: club A runs shows A1 and A2; club B runs show B. Secretary A is club A's
-- club-scoped secretary (so she manages A1 AND A2); secretary B is club B's.
--
-- Asserts:
--   1. volunteers: secretary A is refused on show B for insert, update and delete,
--      and cannot move her own volunteer into show B. Control: she inserts on A1.
--   2. volunteer_class_assignments: secretary A is refused for insert, update and
--      delete on show B's assignment; she cannot tie her volunteer to a class of
--      show B, nor of her own club's OTHER show A2 (red before the migration: both
--      inserts succeeded), nor point an existing assignment at either. Control: she
--      inserts and edits an assignment on A1, and secretary B deletes B's.
--   3. Moves: with an A1 assignment in place, moving the volunteer to A2, the class
--      to A2's trial, or the trial to A2 is refused with 23514 (Codex finding 1).
--      Control: a volunteer with no assignment moves from A1 to A2.
--
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.

begin;

insert into public.roles (id, name, description, is_system)
values ('00000000-0000-0000-0000-000002333801', 'secretary', 'MYK9-2333 fixture', true)
on conflict (name) do nothing;

insert into public.clubs (id, name)
values
  ('00000000-0000-0000-0000-000002333001', 'MYK9-2333 Club A'),
  ('00000000-0000-0000-0000-000002333002', 'MYK9-2333 Club B');

-- 021 = A1, 022 = A2 (both club A), 023 = B.
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values
  ('00000000-0000-0000-0000-000002333021', 'MYK9-2333 Show A1', 'AKC',
   current_date, current_date, '00000000-0000-0000-0000-000002333001', 'published'),
  ('00000000-0000-0000-0000-000002333022', 'MYK9-2333 Show A2', 'AKC',
   current_date, current_date, '00000000-0000-0000-0000-000002333001', 'published'),
  ('00000000-0000-0000-0000-000002333023', 'MYK9-2333 Show B', 'AKC',
   current_date, current_date, '00000000-0000-0000-0000-000002333002', 'published');

insert into public.trials (id, show_id, name, date, registry_id)
values
  ('00000000-0000-0000-0000-000002333031', '00000000-0000-0000-0000-000002333021',
   'MYK9-2333 Trial A1', current_date, 'AKC'),
  ('00000000-0000-0000-0000-000002333032', '00000000-0000-0000-0000-000002333022',
   'MYK9-2333 Trial A2', current_date, 'AKC'),
  ('00000000-0000-0000-0000-000002333033', '00000000-0000-0000-0000-000002333023',
   'MYK9-2333 Trial B', current_date, 'AKC');

insert into public.classes (id, trial_id, name, status)
values
  ('00000000-0000-0000-0000-000002333041', '00000000-0000-0000-0000-000002333031',
   'Container Novice', 'upcoming'),
  ('00000000-0000-0000-0000-000002333042', '00000000-0000-0000-0000-000002333032',
   'Container Novice', 'upcoming'),
  ('00000000-0000-0000-0000-000002333043', '00000000-0000-0000-0000-000002333033',
   'Container Novice', 'upcoming');

insert into public.people (id, first_name, last_name, email)
values
  ('00000000-0000-0000-0000-000002333011', 'MYK9-2333', 'SecretaryA', 'myk9-2333-secretary-a@example.test'),
  ('00000000-0000-0000-0000-000002333012', 'MYK9-2333', 'SecretaryB', 'myk9-2333-secretary-b@example.test');

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
values
  ('00000000-0000-0000-0000-000002333101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2333-secretary-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002333102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2333-secretary-b@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

insert into public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
select person_id, r.id, club_id, true, auth_id
from (values
  ('00000000-0000-0000-0000-000002333011'::uuid, '00000000-0000-0000-0000-000002333001'::uuid, '00000000-0000-0000-0000-000002333101'::uuid),
  ('00000000-0000-0000-0000-000002333012'::uuid, '00000000-0000-0000-0000-000002333002'::uuid, '00000000-0000-0000-0000-000002333102'::uuid)
) as staff(person_id, club_id, auth_id)
join public.roles r on r.name = 'secretary';

-- 051 = A1 volunteer (gets an assignment), 052 = B volunteer, 053 = A1 volunteer
-- with no assignment (move control).
insert into public.volunteers (id, name, show_id)
values
  ('00000000-0000-0000-0000-000002333051', 'MYK9-2333 Volunteer A1', '00000000-0000-0000-0000-000002333021'),
  ('00000000-0000-0000-0000-000002333052', 'MYK9-2333 Volunteer B', '00000000-0000-0000-0000-000002333023'),
  ('00000000-0000-0000-0000-000002333053', 'MYK9-2333 Volunteer A1 spare', '00000000-0000-0000-0000-000002333021');

-- Show B's own assignment, seeded as the table owner.
insert into public.volunteer_class_assignments (id, volunteer_id, class_id, role_name)
values ('00000000-0000-0000-0000-000002333062', '00000000-0000-0000-0000-000002333052',
  '00000000-0000-0000-0000-000002333043', 'Steward');

-- Runs one statement as `caller` through the same role/claims PostgREST sets.
-- Returns the SQLSTATE it failed with, or 'ok:<rows affected>'.
create function pg_temp.run_as(caller uuid, stmt text)
returns text language plpgsql as $$
declare
  v_rows bigint;
  v_state text;
begin
  perform set_config('request.jwt.claim.sub', caller::text, true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', caller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    execute stmt;
    get diagnostics v_rows = row_count;
    v_state := 'ok:' || v_rows;
  exception when others then
    v_state := sqlstate;
  end;
  reset role;
  return v_state;
end;
$$;

create function pg_temp.expect(label text, got text, want text)
returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL %: expected %, got %', label, want, got;
  end if;
  raise notice 'PASS %', label;
end;
$$;

do $$
declare
  sec_a constant uuid := '00000000-0000-0000-0000-000002333101';
  sec_b constant uuid := '00000000-0000-0000-0000-000002333102';
begin
  -- Fixture control: secretary A manages A1 and A2 and not B, so no refusal below
  -- can pass because her role failed to land.
  perform set_config('request.jwt.claim.sub', sec_a::text, true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', sec_a, 'role', 'authenticated')::text, true);
  if not public.can_manage_show('00000000-0000-0000-0000-000002333021')
     or not public.can_manage_show('00000000-0000-0000-0000-000002333022')
     or public.can_manage_show('00000000-0000-0000-0000-000002333023') then
    raise exception 'FAIL fixture: secretary A should manage A1 and A2 and not B';
  end if;
  raise notice 'PASS fixture control';

  -- 1. volunteers ----------------------------------------------------------------
  perform pg_temp.expect('volunteers: A refused insert on show B',
    pg_temp.run_as(sec_a, $q$insert into public.volunteers (name, show_id)
      values ('x', '00000000-0000-0000-0000-000002333023')$q$), '42501');
  perform pg_temp.expect('volunteers: A update on show B touches nothing',
    pg_temp.run_as(sec_a, $q$update public.volunteers set notes = 'hijack'
      where id = '00000000-0000-0000-0000-000002333052'$q$), 'ok:0');
  perform pg_temp.expect('volunteers: A delete on show B touches nothing',
    pg_temp.run_as(sec_a, $q$delete from public.volunteers
      where id = '00000000-0000-0000-0000-000002333052'$q$), 'ok:0');
  perform pg_temp.expect('volunteers: A cannot move her volunteer into show B',
    pg_temp.run_as(sec_a, $q$update public.volunteers
      set show_id = '00000000-0000-0000-0000-000002333023'
      where id = '00000000-0000-0000-0000-000002333053'$q$), '42501');
  perform pg_temp.expect('volunteers: A inserts on her own show (control)',
    pg_temp.run_as(sec_a, $q$insert into public.volunteers (name, show_id)
      values ('MYK9-2333 new', '00000000-0000-0000-0000-000002333021')$q$), 'ok:1');

  -- 2. volunteer_class_assignments -------------------------------------------------
  perform pg_temp.expect('assignments: A refused tying her volunteer to a class of show B',
    pg_temp.run_as(sec_a, $q$insert into public.volunteer_class_assignments
      (volunteer_id, class_id, role_name)
      values ('00000000-0000-0000-0000-000002333051',
              '00000000-0000-0000-0000-000002333043', 'Steward')$q$), '42501');
  perform pg_temp.expect('assignments: A refused tying her A1 volunteer to a class of A2',
    pg_temp.run_as(sec_a, $q$insert into public.volunteer_class_assignments
      (volunteer_id, class_id, role_name)
      values ('00000000-0000-0000-0000-000002333051',
              '00000000-0000-0000-0000-000002333042', 'Steward')$q$), '42501');
  perform pg_temp.expect('assignments: A refused inserting show B''s volunteer',
    pg_temp.run_as(sec_a, $q$insert into public.volunteer_class_assignments
      (volunteer_id, class_id, role_name)
      values ('00000000-0000-0000-0000-000002333052',
              '00000000-0000-0000-0000-000002333043', 'Runner')$q$), '42501');
  perform pg_temp.expect('assignments: A inserts on her own show (control)',
    pg_temp.run_as(sec_a, $q$insert into public.volunteer_class_assignments
      (id, volunteer_id, class_id, role_name)
      values ('00000000-0000-0000-0000-000002333061',
              '00000000-0000-0000-0000-000002333051',
              '00000000-0000-0000-0000-000002333041', 'Steward')$q$), 'ok:1');
  perform pg_temp.expect('assignments: A update on show B touches nothing',
    pg_temp.run_as(sec_a, $q$update public.volunteer_class_assignments set notes = 'hijack'
      where id = '00000000-0000-0000-0000-000002333062'$q$), 'ok:0');
  perform pg_temp.expect('assignments: A delete on show B touches nothing',
    pg_temp.run_as(sec_a, $q$delete from public.volunteer_class_assignments
      where id = '00000000-0000-0000-0000-000002333062'$q$), 'ok:0');
  perform pg_temp.expect('assignments: A refused pointing her assignment at a class of show B',
    pg_temp.run_as(sec_a, $q$update public.volunteer_class_assignments
      set class_id = '00000000-0000-0000-0000-000002333043'
      where id = '00000000-0000-0000-0000-000002333061'$q$), '42501');
  perform pg_temp.expect('assignments: A refused pointing her assignment at a class of A2',
    pg_temp.run_as(sec_a, $q$update public.volunteer_class_assignments
      set class_id = '00000000-0000-0000-0000-000002333042'
      where id = '00000000-0000-0000-0000-000002333061'$q$), '42501');
  perform pg_temp.expect('assignments: A edits her own assignment (control)',
    pg_temp.run_as(sec_a, $q$update public.volunteer_class_assignments set notes = 'ok'
      where id = '00000000-0000-0000-0000-000002333061'$q$), 'ok:1');

  -- 3. Moves that would split an assignment across shows ---------------------------
  perform pg_temp.expect('moves: volunteer with an A1 assignment cannot move to A2',
    pg_temp.run_as(sec_a, $q$update public.volunteers
      set show_id = '00000000-0000-0000-0000-000002333022'
      where id = '00000000-0000-0000-0000-000002333051'$q$), '23514');
  perform pg_temp.expect('moves: class with an A1 assignment cannot move to A2''s trial',
    pg_temp.run_as(sec_a, $q$update public.classes
      set trial_id = '00000000-0000-0000-0000-000002333032'
      where id = '00000000-0000-0000-0000-000002333041'$q$), '23514');
  perform pg_temp.expect('moves: trial with an A1 assignment cannot move to A2',
    pg_temp.run_as(sec_a, $q$update public.trials
      set show_id = '00000000-0000-0000-0000-000002333022'
      where id = '00000000-0000-0000-0000-000002333031'$q$), '23514');
  perform pg_temp.expect('moves: volunteer with no assignment moves A1 to A2 (control)',
    pg_temp.run_as(sec_a, $q$update public.volunteers
      set show_id = '00000000-0000-0000-0000-000002333022'
      where id = '00000000-0000-0000-0000-000002333053'$q$), 'ok:1');

  -- Show B's rows are intact, and B's own secretary can still remove them.
  if (select notes from public.volunteers
       where id = '00000000-0000-0000-0000-000002333052') is not null
     or (select notes from public.volunteer_class_assignments
          where id = '00000000-0000-0000-0000-000002333062') is not null then
    raise exception 'FAIL show B rows were changed by secretary A';
  end if;
  raise notice 'PASS show B rows intact';

  perform pg_temp.expect('assignments: B deletes her own assignment (control)',
    pg_temp.run_as(sec_b, $q$delete from public.volunteer_class_assignments
      where id = '00000000-0000-0000-0000-000002333062'$q$), 'ok:1');

  -- No cross-show assignment exists at the end.
  if exists (
    select 1
    from public.volunteer_class_assignments vca
    join public.volunteers v on v.id = vca.volunteer_id
    join public.classes c on c.id = vca.class_id
    join public.trials t on t.id = c.trial_id
    where v.show_id is distinct from t.show_id
  ) then
    raise exception 'FAIL a cross-show assignment exists';
  end if;
  raise notice 'PASS no cross-show assignment';
end;
$$;

rollback;
