-- MYK9-2347: a show or judge change that arrives while the drain holds a lease on the ready
-- job queues a job of its own; with no lease it still coalesces into the one ready job.
--
--   A. show edit, no lease: two edits are one ready job per person (due time pushed out)
--   B. show edit while the ready job is leased: a NEW ready job; the leased row is untouched
--   C. judge edit, no lease: two class changes are one ready job per person
--   D. judge edit while the ready job is leased: a NEW ready job; the leased row is untouched
--
-- Fixtures roll back. Every now() below is the transaction start, so due times compare exactly.

begin;

insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000002347001', 'MYK9-2347 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status, venue_name, address, city) values
  ('00000000-0000-0000-0000-000002347002', 'MYK9-2347 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002347001', 'published', 'Old Barn', '1 Old Road', 'Oldtown');
insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
  ('00000000-0000-0000-0000-000002347003', '00000000-0000-0000-0000-000002347002', 'MYK9-2347 Trial', current_date, 'AKC', 'Scent Work');
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000002347004', '00000000-0000-0000-0000-000002347003', 'Container Novice A', 'upcoming', 'Container', 'Novice', 'A');
insert into public.people (id, first_name, last_name, email) values
  ('00000000-0000-0000-0000-000002347021', 'Ada', 'Owner', 'ada@example.test'),
  ('00000000-0000-0000-0000-000002347051', 'Judge', 'One', 'j1@example.test'),
  ('00000000-0000-0000-0000-000002347052', 'Judge', 'Two', 'j2@example.test'),
  ('00000000-0000-0000-0000-000002347053', 'Judge', 'Three', 'j3@example.test');
insert into public.dogs (id, name, call_name, breed, owner_id) values
  ('00000000-0000-0000-0000-000002347031', 'Ada Dog', 'One', 'Beagle', '00000000-0000-0000-0000-000002347021');

alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000002347041', '00000000-0000-0000-0000-000002347031', '00000000-0000-0000-0000-000002347004', '00000000-0000-0000-0000-000002347002', '00000000-0000-0000-0000-000002347003', null, 'confirmed', '1', 1, 'no-status');
alter table public.entries enable trigger trg_entries_require_dog_registration;

insert into public.judge_assignments (id, person_id, show_id, trial_id, class_id, status) values
  ('00000000-0000-0000-0000-000002347061', '00000000-0000-0000-0000-000002347051', '00000000-0000-0000-0000-000002347002', '00000000-0000-0000-0000-000002347003', '00000000-0000-0000-0000-000002347004', 'confirmed');

create or replace function pg_temp.jobs(p_step text, p_status text default 'ready') returns integer
language sql as $$
  select count(*)::integer from public.show_lifecycle_email_jobs
   where show_id = '00000000-0000-0000-0000-000002347002' and step_type = p_step and status = p_status
$$;

create or replace function pg_temp.replace_judge(p_person uuid) returns void
language plpgsql as $$
begin
  delete from public.judge_assignments where class_id = '00000000-0000-0000-0000-000002347004';
  insert into public.judge_assignments (person_id, show_id, trial_id, class_id, status)
  values (p_person, '00000000-0000-0000-0000-000002347002', '00000000-0000-0000-0000-000002347003',
          '00000000-0000-0000-0000-000002347004', 'confirmed');
end $$;

-- A
do $$
declare
  v_show uuid := '00000000-0000-0000-0000-000002347002';
begin
  update public.shows set venue_name = 'Barn Two' where id = v_show;
  update public.shows set venue_name = 'Barn Three' where id = v_show;
  if pg_temp.jobs('show_changed') <> 1 then
    raise exception 'FAIL A two unleased edits should be one ready job, found %', pg_temp.jobs('show_changed');
  end if;
  raise notice 'PASS A show edits with no lease coalesce into one ready job';
end $$;

-- B
do $$
declare
  v_show uuid := '00000000-0000-0000-0000-000002347002';
  v_first uuid;
  v_key text;
begin
  select id, idempotency_key into v_first, v_key from public.show_lifecycle_email_jobs
   where show_id = v_show and step_type = 'show_changed' and status = 'ready';
  update public.show_lifecycle_email_jobs
     set attempt_id = gen_random_uuid(), claimed_until = now() + interval '10 minutes'
   where id = v_first;
  update public.shows set venue_name = 'Barn Four' where id = v_show;
  if pg_temp.jobs('show_changed') <> 2 then
    raise exception 'FAIL B an edit while leased should add a second ready job, found %', pg_temp.jobs('show_changed');
  end if;
  if not exists (select 1 from public.show_lifecycle_email_jobs
                  where id = v_first and claimed_until is not null and idempotency_key = v_key
                    and due_at = now() + interval '5 minutes' and status = 'ready') then
    raise exception 'FAIL B the leased job was changed';
  end if;
  if (select count(*) from public.show_lifecycle_email_jobs
       where show_id = v_show and step_type = 'show_changed' and id <> v_first
         and claimed_until is null and status = 'ready' and idempotency_key <> v_key) <> 1 then
    raise exception 'FAIL B the new edit should wait in an unleased job of its own';
  end if;
  raise notice 'PASS B a show edit while leased queues a separate job';
end $$;

-- C
do $$
begin
  perform pg_temp.replace_judge('00000000-0000-0000-0000-000002347052');
  perform pg_temp.replace_judge('00000000-0000-0000-0000-000002347053');
  if pg_temp.jobs('judge_changed') <> 1 then
    raise exception 'FAIL C two unleased judge changes should be one ready job, found %', pg_temp.jobs('judge_changed');
  end if;
  if (select judge_changes from public.show_lifecycle_email_jobs
       where step_type = 'judge_changed' and show_id = '00000000-0000-0000-0000-000002347002')
     <> jsonb_build_object('00000000-0000-0000-0000-000002347004', '00000000-0000-0000-0000-000002347051') then
    raise exception 'FAIL C the was-judge should stay the one before the first change';
  end if;
  raise notice 'PASS C judge changes with no lease coalesce into one ready job';
end $$;

-- D
do $$
declare
  v_show uuid := '00000000-0000-0000-0000-000002347002';
  v_first uuid;
  v_key text;
begin
  select id, idempotency_key into v_first, v_key from public.show_lifecycle_email_jobs
   where show_id = v_show and step_type = 'judge_changed' and status = 'ready';
  update public.show_lifecycle_email_jobs
     set attempt_id = gen_random_uuid(), claimed_until = now() + interval '10 minutes'
   where id = v_first;
  perform pg_temp.replace_judge('00000000-0000-0000-0000-000002347051');
  if pg_temp.jobs('judge_changed') <> 2 then
    raise exception 'FAIL D a judge change while leased should add a second ready job, found %', pg_temp.jobs('judge_changed');
  end if;
  if not exists (select 1 from public.show_lifecycle_email_jobs
                  where id = v_first and claimed_until is not null and idempotency_key = v_key
                    and judge_changes = jsonb_build_object('00000000-0000-0000-0000-000002347004', '00000000-0000-0000-0000-000002347051')) then
    raise exception 'FAIL D the leased job was changed';
  end if;
  if (select judge_changes from public.show_lifecycle_email_jobs
       where show_id = v_show and step_type = 'judge_changed' and id <> v_first and claimed_until is null)
     <> jsonb_build_object('00000000-0000-0000-0000-000002347004', '00000000-0000-0000-0000-000002347053') then
    raise exception 'FAIL D the new job should record the judge before this change';
  end if;
  raise notice 'PASS D a judge change while leased queues a separate job';
end $$;

rollback;
