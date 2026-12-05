-- MYK9-2347: on a ready job, claimed_until is only ever a live lease.
--
--   A. a show edit while the person's show_changed email is going out queues a NEW job and
--      leaves the leased one exactly as claimed; a later edit merges into the new job
--   B. the same for judge_changed: the leased job's judge_changes never change
--   C. a refused send is released: the lease and attempt clear, the retry waits in retry_at,
--      due_at stays; the claim waits for retry_at and clears it when it takes the job
--   D. a released (retrying) job is in the index again: a new edit merges into it
--   E. a refused job released while a newer job waits is skipped, and the newer job takes its
--      changes (the older "was" judge wins)
--   F. a release by an attempt that no longer holds the job changes nothing
--   E2. the same hand-over when the OLDER job was released first (a drain reclaimed both and
--      both were refused): changes merge by creation order, the older "was" still wins
--   G. the release is service_role only; an API role cannot write retry_at
--   H. the sender deployed before this change (a refused send writes a future claimed_until
--      with no attempt, as service_role) gets the same rule: the wait moves to retry_at, or
--      the job gives way to a newer waiting job
--
-- Fixtures roll back. Every now() below is the transaction start.

begin;

insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000002347001', 'MYK9-2347 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status, venue_name, address, city) values
  ('00000000-0000-0000-0000-000002347002', 'MYK9-2347 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002347001', 'published', 'Old Barn', '1 Old Road', 'Oldtown');
insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
  ('00000000-0000-0000-0000-000002347003', '00000000-0000-0000-0000-000002347002', 'MYK9-2347 Trial', current_date, 'AKC', 'Scent Work');
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000002347004', '00000000-0000-0000-0000-000002347003', 'Container Novice A', 'upcoming', 'Container', 'Novice', 'A'),
  ('00000000-0000-0000-0000-000002347005', '00000000-0000-0000-0000-000002347003', 'Interior Novice A', 'upcoming', 'Interior', 'Novice', 'A');
insert into public.people (id, first_name, last_name, email) values
  ('00000000-0000-0000-0000-000002347021', 'Ada', 'Owner', 'ada@example.test'),
  ('00000000-0000-0000-0000-000002347051', 'Judge', 'One', 'j1@example.test'),
  ('00000000-0000-0000-0000-000002347052', 'Judge', 'Two', 'j2@example.test'),
  ('00000000-0000-0000-0000-000002347053', 'Judge', 'Three', 'j3@example.test');
insert into public.dogs (id, name, call_name, breed, owner_id) values
  ('00000000-0000-0000-0000-000002347031', 'Ada Dog', 'Ada', 'Beagle', '00000000-0000-0000-0000-000002347021');

alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000002347041', '00000000-0000-0000-0000-000002347031', '00000000-0000-0000-0000-000002347004', '00000000-0000-0000-0000-000002347002', '00000000-0000-0000-0000-000002347003', null, 'confirmed', '1', 1, 'no-status'),
  ('00000000-0000-0000-0000-000002347042', '00000000-0000-0000-0000-000002347031', '00000000-0000-0000-0000-000002347005', '00000000-0000-0000-0000-000002347002', '00000000-0000-0000-0000-000002347003', null, 'confirmed', '2', 1, 'no-status');
alter table public.entries enable trigger trg_entries_require_dog_registration;

-- Both classes start with Judge One, before anything is watched.
insert into public.judge_assignments (person_id, show_id, trial_id, class_id, status) values
  ('00000000-0000-0000-0000-000002347051', '00000000-0000-0000-0000-000002347002', '00000000-0000-0000-0000-000002347003', '00000000-0000-0000-0000-000002347004', 'confirmed'),
  ('00000000-0000-0000-0000-000002347051', '00000000-0000-0000-0000-000002347002', '00000000-0000-0000-0000-000002347003', '00000000-0000-0000-0000-000002347005', 'confirmed');

create or replace function pg_temp.jobs(p_step text, p_status text default 'ready') returns integer
language sql as $$
  select count(*)::integer from public.show_lifecycle_email_jobs
   where show_id = '00000000-0000-0000-0000-000002347002' and step_type = p_step and status = p_status
$$;

create or replace function pg_temp.replace_judge(p_class uuid, p_person uuid) returns void
language plpgsql as $$
begin
  delete from public.judge_assignments where class_id = p_class;
  insert into public.judge_assignments (person_id, show_id, trial_id, class_id, status)
  values (p_person, '00000000-0000-0000-0000-000002347002', '00000000-0000-0000-0000-000002347003', p_class, 'confirmed');
end $$;

-- The drain's claim, for one step only: the other step's jobs are pushed out of reach first.
create or replace function pg_temp.claim(p_step text) returns setof uuid
language plpgsql as $$
begin
  update public.show_lifecycle_email_jobs set auto_send = false
   where show_id = '00000000-0000-0000-0000-000002347002' and step_type <> p_step and status = 'ready';
  return query select c.job_id from public.claim_due_auto_email_jobs(10, now() + interval '10 minutes') c;
  update public.show_lifecycle_email_jobs set auto_send = true
   where show_id = '00000000-0000-0000-0000-000002347002' and step_type <> p_step and status = 'ready';
end $$;

-- A
do $$
declare
  v_leased record;
  v_after record;
begin
  update public.trials set date = current_date + 7 where id = '00000000-0000-0000-0000-000002347003';
  if pg_temp.jobs('show_changed') <> 1 then
    raise exception 'FAIL A.0 expected 1 show_changed job, found %', pg_temp.jobs('show_changed');
  end if;
  update public.show_lifecycle_email_jobs set due_at = now() - interval '1 minute'
   where step_type = 'show_changed' and show_id = '00000000-0000-0000-0000-000002347002';
  perform pg_temp.claim('show_changed');
  select * into v_leased from public.show_lifecycle_email_jobs
   where step_type = 'show_changed' and show_id = '00000000-0000-0000-0000-000002347002';
  if v_leased.attempt_id is null or v_leased.claimed_until is null then
    raise exception 'FAIL A.1 the claim did not lease the job: %', row_to_json(v_leased);
  end if;

  -- The secretary edits the venue while that email is going out.
  update public.shows set address = '2 New Road' where id = '00000000-0000-0000-0000-000002347002';
  if pg_temp.jobs('show_changed') <> 2 then
    raise exception 'FAIL A.2 an edit during the send should queue a second job, found %', pg_temp.jobs('show_changed');
  end if;
  select * into v_after from public.show_lifecycle_email_jobs where id = v_leased.id;
  if row_to_json(v_after)::jsonb <> row_to_json(v_leased)::jsonb then
    raise exception 'FAIL A.3 the leased job changed: % became %', row_to_json(v_leased), row_to_json(v_after);
  end if;

  -- Another edit merges into the new, unleased job.
  update public.shows set city = 'Newtown' where id = '00000000-0000-0000-0000-000002347002';
  if pg_temp.jobs('show_changed') <> 2 then
    raise exception 'FAIL A.4 a later edit should merge into the waiting job, found %', pg_temp.jobs('show_changed');
  end if;
  raise notice 'PASS A a show edit during a send queues a new job and leaves the leased one alone';
end $$;

-- B
do $$
declare
  v_leased record;
  v_after record;
  v_new record;
begin
  perform pg_temp.replace_judge('00000000-0000-0000-0000-000002347004', '00000000-0000-0000-0000-000002347052');
  update public.show_lifecycle_email_jobs set due_at = now() - interval '1 minute'
   where step_type = 'judge_changed' and show_id = '00000000-0000-0000-0000-000002347002';
  perform pg_temp.claim('judge_changed');
  select * into v_leased from public.show_lifecycle_email_jobs
   where step_type = 'judge_changed' and show_id = '00000000-0000-0000-0000-000002347002';
  if v_leased.claimed_until is null then
    raise exception 'FAIL B.0 the judge_changed job was not leased';
  end if;

  -- Interior's judge changes while the Container email is going out.
  perform pg_temp.replace_judge('00000000-0000-0000-0000-000002347005', '00000000-0000-0000-0000-000002347053');
  select * into v_after from public.show_lifecycle_email_jobs where id = v_leased.id;
  if row_to_json(v_after)::jsonb <> row_to_json(v_leased)::jsonb then
    raise exception 'FAIL B.1 the leased job changed: % became %', row_to_json(v_leased), row_to_json(v_after);
  end if;
  select * into v_new from public.show_lifecycle_email_jobs
   where step_type = 'judge_changed' and status = 'ready' and id <> v_leased.id
     and show_id = '00000000-0000-0000-0000-000002347002';
  if v_new.id is null or v_new.claimed_until is not null
     or v_new.judge_changes <> jsonb_build_object('00000000-0000-0000-0000-000002347005', '00000000-0000-0000-0000-000002347051') then
    raise exception 'FAIL B.2 the new change is not a job of its own: %', row_to_json(v_new);
  end if;
  raise notice 'PASS B a judge edit during a send queues a new job and leaves the leased one alone';
end $$;

-- C, D, E: the show_changed pair from A. Release the leased one with no newer job first: clear
-- the new job out of the way, then put it back for E.
create temp table t2347_waiting as
  select * from public.show_lifecycle_email_jobs
   where step_type = 'show_changed' and status = 'ready' and claimed_until is null
     and show_id = '00000000-0000-0000-0000-000002347002';
delete from public.show_lifecycle_email_jobs where id in (select id from t2347_waiting);

-- C
do $$
declare
  v_job record;
  v_after record;
  v_result text;
  v_claimed uuid;
begin
  select * into v_job from public.show_lifecycle_email_jobs
   where step_type = 'show_changed' and status = 'ready' and show_id = '00000000-0000-0000-0000-000002347002';
  v_result := public.release_refused_auto_email_job(v_job.id, v_job.attempt_id, now() + interval '5 minutes');
  select * into v_after from public.show_lifecycle_email_jobs where id = v_job.id;
  if v_result <> 'released' or v_after.status <> 'ready' or v_after.attempt_id is not null
     or v_after.claimed_until is not null
     or v_after.retry_at is distinct from now() + interval '5 minutes'
     or v_after.due_at is distinct from v_job.due_at then
    raise exception 'FAIL C.0 the release is wrong (%): %', v_result, row_to_json(v_after);
  end if;
  if exists (select 1 from pg_temp.claim('show_changed')) then
    raise exception 'FAIL C.1 the claim took a job still waiting out its retry';
  end if;
  update public.show_lifecycle_email_jobs set retry_at = now() - interval '1 second' where id = v_job.id;
  select c into v_claimed from pg_temp.claim('show_changed') c;
  select * into v_after from public.show_lifecycle_email_jobs where id = v_job.id;
  if v_claimed is distinct from v_job.id or v_after.retry_at is not null or v_after.claimed_until is null then
    raise exception 'FAIL C.2 the claim did not take the job once its retry was due: %', row_to_json(v_after);
  end if;
  -- Refused again: released for the next part.
  perform public.release_refused_auto_email_job(v_job.id, v_after.attempt_id, now() + interval '15 minutes');
  raise notice 'PASS C a refused send clears the lease and waits in retry_at';
end $$;

-- D
do $$
begin
  update public.shows set venue_name = 'New Barn' where id = '00000000-0000-0000-0000-000002347002';
  if pg_temp.jobs('show_changed') <> 1 then
    raise exception 'FAIL D a new edit should merge into the retrying job, found % ready', pg_temp.jobs('show_changed');
  end if;
  if exists (select 1 from public.show_lifecycle_email_jobs
              where step_type = 'show_changed' and status = 'ready'
                and show_id = '00000000-0000-0000-0000-000002347002'
                and (due_at is distinct from now() + interval '5 minutes'
                     or retry_at is distinct from now() + interval '15 minutes')) then
    raise exception 'FAIL D the merge should push due_at out and keep the retry wait';
  end if;
  raise notice 'PASS D a retrying job takes new edits again';
end $$;

-- E: the judge_changed pair from B. The leased Container job is refused while the Interior job waits.
do $$
declare
  v_leased record;
  v_newer record;
  v_result text;
begin
  -- The leased job also names Interior's judge before ANY change; the newer job's "was" for
  -- Interior is a later judge. The older one must win.
  select * into v_leased from public.show_lifecycle_email_jobs
   where step_type = 'judge_changed' and status = 'ready' and claimed_until is not null
     and show_id = '00000000-0000-0000-0000-000002347002';
  -- Created by an earlier edit (one transaction here, so now() would tie them).
  update public.show_lifecycle_email_jobs
     set judge_changes = judge_changes || jsonb_build_object('00000000-0000-0000-0000-000002347005', '00000000-0000-0000-0000-000002347099'),
         created_at = now() - interval '1 minute'
   where id = v_leased.id;
  v_result := public.release_refused_auto_email_job(v_leased.id, v_leased.attempt_id, now() + interval '5 minutes');
  if v_result <> 'superseded' then
    raise exception 'FAIL E.0 expected superseded, got %', v_result;
  end if;
  if (select status from public.show_lifecycle_email_jobs where id = v_leased.id) <> 'skipped'
     or pg_temp.jobs('judge_changed') <> 1 then
    raise exception 'FAIL E.1 the refused job should be skipped beside one waiting job';
  end if;
  select * into v_newer from public.show_lifecycle_email_jobs
   where step_type = 'judge_changed' and status = 'ready' and show_id = '00000000-0000-0000-0000-000002347002';
  if v_newer.judge_changes <> jsonb_build_object(
       '00000000-0000-0000-0000-000002347004', '00000000-0000-0000-0000-000002347051',
       '00000000-0000-0000-0000-000002347005', '00000000-0000-0000-0000-000002347099') then
    raise exception 'FAIL E.2 the waiting job did not take the refused one''s changes: %', v_newer.judge_changes;
  end if;
  raise notice 'PASS E a refused job gives way to the newer job, which carries every change';
end $$;

-- F
do $$
declare
  v_job record;
  v_after record;
begin
  update public.show_lifecycle_email_jobs set due_at = now() - interval '1 minute', retry_at = null
   where step_type = 'show_changed' and status = 'ready' and show_id = '00000000-0000-0000-0000-000002347002';
  perform pg_temp.claim('show_changed');
  select * into v_job from public.show_lifecycle_email_jobs
   where step_type = 'show_changed' and status = 'ready' and show_id = '00000000-0000-0000-0000-000002347002';
  if public.release_refused_auto_email_job(v_job.id, gen_random_uuid(), now() + interval '5 minutes') <> 'stale' then
    raise exception 'FAIL F.0 a release by another attempt was not refused';
  end if;
  select * into v_after from public.show_lifecycle_email_jobs where id = v_job.id;
  if row_to_json(v_after)::jsonb <> row_to_json(v_job)::jsonb then
    raise exception 'FAIL F.1 a stale release changed the job';
  end if;
  raise notice 'PASS F a stale release changes nothing';
end $$;

-- E2
do $$
declare
  v_c4 text := '00000000-0000-0000-0000-000002347004';
  v_c5 text := '00000000-0000-0000-0000-000002347005';
  v_older record;
  v_newer record;
  v_result text;
begin
  delete from public.show_lifecycle_email_jobs
   where step_type = 'judge_changed' and show_id = '00000000-0000-0000-0000-000002347002';
  perform pg_temp.replace_judge(v_c4::uuid, '00000000-0000-0000-0000-000002347051');
  update public.show_lifecycle_email_jobs set due_at = now() - interval '1 minute'
   where step_type = 'judge_changed' and show_id = '00000000-0000-0000-0000-000002347002';
  perform pg_temp.claim('judge_changed');
  -- An edit during that send: a job of its own, created after the first.
  perform pg_temp.replace_judge(v_c5::uuid, '00000000-0000-0000-0000-000002347051');
  select * into v_older from public.show_lifecycle_email_jobs
   where step_type = 'judge_changed' and claimed_until is not null and show_id = '00000000-0000-0000-0000-000002347002';
  select * into v_newer from public.show_lifecycle_email_jobs
   where step_type = 'judge_changed' and claimed_until is null and show_id = '00000000-0000-0000-0000-000002347002';
  -- The first send died (its lease ran out) and the newer job came due: one drain claims both.
  update public.show_lifecycle_email_jobs
     set created_at = now() - interval '1 minute', claimed_until = now() - interval '1 second'
   where id = v_older.id;
  update public.show_lifecycle_email_jobs set due_at = now() - interval '1 minute' where id = v_newer.id;
  if (select count(*) from pg_temp.claim('judge_changed')) <> 2 then
    raise exception 'FAIL E2.0 the drain should claim both jobs';
  end if;
  -- Overlapping changes, so the order shows: the newer job also names class 4 with a later "was".
  update public.show_lifecycle_email_jobs set entry_changes = '["older"]'::jsonb where id = v_older.id;
  update public.show_lifecycle_email_jobs
     set entry_changes = '["newer"]'::jsonb,
         judge_changes = judge_changes || jsonb_build_object(v_c4, '00000000-0000-0000-0000-000002347099')
   where id = v_newer.id;
  select * into v_older from public.show_lifecycle_email_jobs where id = v_older.id;
  select * into v_newer from public.show_lifecycle_email_jobs where id = v_newer.id;

  -- Both refused; the OLDER one is released first.
  v_result := public.release_refused_auto_email_job(v_older.id, v_older.attempt_id, now() + interval '5 minutes');
  if v_result <> 'released' then
    raise exception 'FAIL E2.1 the older job should be released, got %', v_result;
  end if;
  v_result := public.release_refused_auto_email_job(v_newer.id, v_newer.attempt_id, now() + interval '5 minutes');
  if v_result <> 'superseded' then
    raise exception 'FAIL E2.2 the newer job should give way, got %', v_result;
  end if;
  select * into v_older from public.show_lifecycle_email_jobs where id = v_older.id;
  if v_older.status <> 'ready'
     or v_older.entry_changes is distinct from '["older", "newer"]'::jsonb
     or v_older.judge_changes is distinct from jsonb_build_object(
          v_c4, '00000000-0000-0000-0000-000002347052',
          v_c5, '00000000-0000-0000-0000-000002347053') then
    raise exception 'FAIL E2.3 the merge reversed the edit history: %', row_to_json(v_older);
  end if;
  raise notice 'PASS E2 a hand-over in either release order keeps the edit history in order';
end $$;

-- G
do $$
begin
  if has_function_privilege('authenticated', 'public.release_refused_auto_email_job(uuid, uuid, timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.release_refused_auto_email_job(uuid, uuid, timestamptz)', 'execute')
     or not has_function_privilege('service_role', 'public.release_refused_auto_email_job(uuid, uuid, timestamptz)', 'execute') then
    raise exception 'FAIL G.0 the release is not service_role only';
  end if;
  if has_column_privilege('authenticated', 'public.show_lifecycle_email_jobs', 'retry_at', 'update')
     or has_column_privilege('anon', 'public.show_lifecycle_email_jobs', 'retry_at', 'update') then
    raise exception 'FAIL G.1 an API role can write retry_at';
  end if;
  raise notice 'PASS G the release and retry_at are server-only';
end $$;

-- H
do $$
declare
  v_job record;
  v_after record;
  v_newer uuid;
begin
  delete from public.show_lifecycle_email_jobs
   where step_type = 'show_changed' and show_id = '00000000-0000-0000-0000-000002347002';
  update public.trials set date = current_date + 11 where id = '00000000-0000-0000-0000-000002347003';
  update public.show_lifecycle_email_jobs set due_at = now() - interval '1 minute'
   where step_type = 'show_changed' and show_id = '00000000-0000-0000-0000-000002347002';
  perform pg_temp.claim('show_changed');
  select * into v_job from public.show_lifecycle_email_jobs
   where step_type = 'show_changed' and status = 'ready' and show_id = '00000000-0000-0000-0000-000002347002';

  -- The old sender's release, as it runs: service_role, compare-and-set on attempt_id.
  set local role service_role;
  update public.show_lifecycle_email_jobs
     set attempt_id = null, claimed_until = now() + interval '5 minutes'
   where id = v_job.id and attempt_id = v_job.attempt_id;
  reset role;
  select * into v_after from public.show_lifecycle_email_jobs where id = v_job.id;
  if v_after.status <> 'ready' or v_after.claimed_until is not null
     or v_after.retry_at is distinct from now() + interval '5 minutes' then
    raise exception 'FAIL H.0 an old-style release kept its wait in claimed_until: %', row_to_json(v_after);
  end if;

  -- Claimed again, an edit arrives during the send, and the old sender is refused again.
  update public.show_lifecycle_email_jobs set retry_at = now() - interval '1 second' where id = v_job.id;
  perform pg_temp.claim('show_changed');
  select * into v_job from public.show_lifecycle_email_jobs where id = v_job.id;
  update public.shows set address = '9 Other Road' where id = '00000000-0000-0000-0000-000002347002';
  select id into v_newer from public.show_lifecycle_email_jobs
   where step_type = 'show_changed' and status = 'ready' and id <> v_job.id
     and show_id = '00000000-0000-0000-0000-000002347002';
  set local role service_role;
  update public.show_lifecycle_email_jobs
     set attempt_id = null, claimed_until = now() + interval '15 minutes'
   where id = v_job.id and attempt_id = v_job.attempt_id;
  reset role;
  if (select status from public.show_lifecycle_email_jobs where id = v_job.id) <> 'skipped'
     or v_newer is null
     or (select status from public.show_lifecycle_email_jobs where id = v_newer) <> 'ready'
     or pg_temp.jobs('show_changed') <> 1 then
    raise exception 'FAIL H.1 an old-style release beside a newer job should give way to it';
  end if;
  raise notice 'PASS H the sender deployed before this change gets the same rule';
end $$;

rollback;
