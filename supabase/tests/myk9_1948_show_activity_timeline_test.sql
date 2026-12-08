-- MYK9-1948: Show activity timeline.
--
-- Behavioral test for 20261208064300_myk9_1948_show_activity_timeline.sql, run only in CI
-- (scripts/qa/run-behavioral-sql-tests.sh).
--
--   A. anon is refused
--   B. a signed-in caller with no role at the show is refused
--   C. a manager reads one line per kept record (status change, score change, release, judge
--      sign-off, registry send, payment, incident, email, close, reopen), newest first, with
--      the actor, dog and class named, and nothing from another show
--   D. p_limit caps the result
--
-- Fixtures roll back.

begin;

insert into auth.users (id, aud, role) values
  ('00000000-0000-0000-0000-000001948101', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-000001948103', 'authenticated', 'authenticated');
-- A trigger gives a new auth user a person row; the fixture names its own below.
delete from public.people
 where auth_user_id in ('00000000-0000-0000-0000-000001948101', '00000000-0000-0000-0000-000001948103');

insert into public.people (id, first_name, last_name, auth_user_id) values
  ('00000000-0000-0000-0000-000001948011', 'Mgr', 'Admin', '00000000-0000-0000-0000-000001948101'),
  ('00000000-0000-0000-0000-000001948013', 'No', 'Role', '00000000-0000-0000-0000-000001948103');
insert into public.user_roles (user_id, role_id, is_active, auth_user_id)
select '00000000-0000-0000-0000-000001948011', r.id, true, '00000000-0000-0000-0000-000001948101'
  from public.roles r where r.name = 'site_admin';

insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000001948020', 'MYK9-1948 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status, closed_at, reopened_at) values
  ('00000000-0000-0000-0000-000001948021', 'MYK9-1948 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000001948020', 'published', '2026-12-01T20:00:00Z', '2026-12-02T15:00:00Z'),
  ('00000000-0000-0000-0000-000001948029', 'MYK9-1948 Other Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000001948020', 'published', '2026-12-03T20:00:00Z', null);
insert into public.show_close_notes (show_id, reopen_reason)
values ('00000000-0000-0000-0000-000001948021', 'Missed a class');
insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
  ('00000000-0000-0000-0000-000001948022', '00000000-0000-0000-0000-000001948021',
   'MYK9-1948 Trial', current_date, 'AKC', 'Scent Work');
insert into public.classes (id, trial_id, name, status, element, level, section, num_areas,
                            results_released_at, results_released_by,
                            judge_signed_off_at, judge_signed_off_by) values
  ('00000000-0000-0000-0000-000001948031', '00000000-0000-0000-0000-000001948022',
   'Container Novice A', 'completed', 'Container', 'Novice', 'A', 1,
   '2026-12-01T18:00:00Z', '00000000-0000-0000-0000-000001948101',
   '2026-12-01T17:00:00Z', '00000000-0000-0000-0000-000001948101');

insert into public.dogs (id, name, call_name, breed)
values ('00000000-0000-0000-0000-000001948051', 'MYK9-1948 Dog 1', 'Willow', 'Beagle');
insert into public.dog_registrations (id, dog_id, organization, registration_number, is_primary)
values ('00000000-0000-0000-0000-000001948061', '00000000-0000-0000-0000-000001948051', 'AKC', 'SR1948', true);

alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000001948041', '00000000-0000-0000-0000-000001948051', '00000000-0000-0000-0000-000001948031',
   '00000000-0000-0000-0000-000001948021', '00000000-0000-0000-0000-000001948022', 'confirmed', '101', 1, 'checked-in');
alter table public.entries enable trigger trg_entries_require_dog_registration;

-- Clear what the fixture inserts wrote on its own, so the counts below are exact.
delete from public.entry_status_history where entry_id = '00000000-0000-0000-0000-000001948041';
delete from public.entry_score_audit where show_id = '00000000-0000-0000-0000-000001948021';

insert into public.entry_status_history (entry_id, previous_status, new_status, changed_by, changed_at, reason)
values ('00000000-0000-0000-0000-000001948041', 'confirmed', 'withdrawn',
        '00000000-0000-0000-0000-000001948011', '2026-12-01T16:00:00Z', 'Dog is lame');
insert into public.entry_score_audit (entry_id, class_id, show_id, changes, actor_display_name, actor_tier, changed_at)
values ('00000000-0000-0000-0000-000001948041', '00000000-0000-0000-0000-000001948031',
        '00000000-0000-0000-0000-000001948021',
        '{"final_placement": {"old": null, "new": 1}, "search_time_seconds": {"old": 40, "new": 41}}'::jsonb,
        'Mgr Admin', 'manager', '2026-12-01T16:30:00Z');
insert into public.result_submissions (id, organization, show_id, sport_type, status, submitted_at, submitted_by)
values ('00000000-0000-0000-0000-000001948071', 'AKC', '00000000-0000-0000-0000-000001948021',
        'scent_work', 'submitted', '2026-12-01T19:00:00Z', '00000000-0000-0000-0000-000001948011'),
       ('00000000-0000-0000-0000-000001948072', 'AKC', '00000000-0000-0000-0000-000001948021',
        'scent_work', 'failed', '2026-12-01T19:30:00Z', '00000000-0000-0000-0000-000001948011');
insert into public.show_payments (show_id, entry_id, kind, amount, method, received_on, recorded_by, created_at)
values ('00000000-0000-0000-0000-000001948021', '00000000-0000-0000-0000-000001948041',
        'payment', 25, 'cash', '2026-12-01', '00000000-0000-0000-0000-000001948101', '2026-12-01T15:00:00Z');
insert into public.show_incidents (show_id, entry_id, dog_name, incident_type, severity, summary,
                                   created_by, created_by_name, occurred_at)
values ('00000000-0000-0000-0000-000001948021', '00000000-0000-0000-0000-000001948041', 'Willow',
        'other', 'note', 'Leash dropped', '00000000-0000-0000-0000-000001948101', 'Mgr Admin',
        '2026-12-01T14:00:00Z');
insert into public.email_log (show_id, email_type, status, recipient_email, created_at)
values ('00000000-0000-0000-0000-000001948021', 'entry_confirmation', 'delivered', 'x@example.com',
        '2026-12-01T13:00:00Z'),
       ('00000000-0000-0000-0000-000001948029', 'entry_confirmation', 'delivered', 'y@example.com',
        '2026-12-01T13:30:00Z');

create or replace function pg_temp.as_account(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_account(uuid) to anon, authenticated;

-- A. anon
set local role anon;
do $$
begin
  begin
    perform * from public.show_activity_timeline('00000000-0000-0000-0000-000001948021');
    raise exception 'FAIL MYK9-1948 A: anon read the timeline';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS MYK9-1948 A: anon is refused';
end;
$$;
reset role;

-- B. no role at the show
select pg_temp.as_account('00000000-0000-0000-0000-000001948103');
set local role authenticated;
do $$
begin
  begin
    perform * from public.show_activity_timeline('00000000-0000-0000-0000-000001948021');
    raise exception 'FAIL MYK9-1948 B: a caller with no role read the timeline';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS MYK9-1948 B: no role at the show is refused';
end;
$$;
reset role;

-- C. a manager
select pg_temp.as_account('00000000-0000-0000-0000-000001948101');
set local role authenticated;
do $$
declare
  v_kinds text[];
  v_row record;
begin
  select array_agg(kind order by occurred_at desc, kind) into v_kinds
    from public.show_activity_timeline('00000000-0000-0000-0000-000001948021');
  if v_kinds is distinct from array[
       'show_reopened', 'show_closed', 'registry_sent', 'results_released', 'judge_signed_off',
       'score_change', 'status_change', 'payment', 'incident', 'email'] then
    raise exception 'FAIL MYK9-1948 C: kinds were %', v_kinds;
  end if;

  select * into v_row from public.show_activity_timeline('00000000-0000-0000-0000-000001948021')
   where kind = 'status_change';
  if v_row.actor_name <> 'Mgr Admin' or v_row.dog_name <> 'Willow'
     or v_row.class_name <> 'Container Novice A'
     or v_row.detail ->> 'new' <> 'withdrawn' or v_row.detail ->> 'reason' <> 'Dog is lame' then
    raise exception 'FAIL MYK9-1948 C: status line was %', to_jsonb(v_row);
  end if;

  select * into v_row from public.show_activity_timeline('00000000-0000-0000-0000-000001948021')
   where kind = 'score_change';
  if v_row.detail -> 'fields' <> '["final_placement", "search_time_seconds"]'::jsonb then
    raise exception 'FAIL MYK9-1948 C: score fields were %', v_row.detail;
  end if;

  select * into v_row from public.show_activity_timeline('00000000-0000-0000-0000-000001948021')
   where kind = 'show_reopened';
  if v_row.detail ->> 'reason' <> 'Missed a class' then
    raise exception 'FAIL MYK9-1948 C: reopen reason was %', v_row.detail;
  end if;

  raise notice 'PASS MYK9-1948 C: a manager reads every kept record, and only this show''s';
end;
$$;

-- D. the limit
do $$
begin
  if (select count(*) from public.show_activity_timeline('00000000-0000-0000-0000-000001948021', 3)) <> 3 then
    raise exception 'FAIL MYK9-1948 D: p_limit did not cap the result';
  end if;
  raise notice 'PASS MYK9-1948 D: p_limit caps the result';
end;
$$;
reset role;

rollback;
