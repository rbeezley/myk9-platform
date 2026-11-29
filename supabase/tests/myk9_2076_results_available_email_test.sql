-- MYK9-2076: the "Results available" email is queued once per exhibitor when the
-- last class of a show is released.
--
--   A. releasing a class that is not the last queues nothing
--   B. releasing the last class queues ONE ready job per exhibitor (two dogs of one
--      owner still make one), with their own results link; a cancelled class, a class
--      with no dogs and a withdrawn dog never block or add a recipient
--   C. undo and redo of a release, and a class released later, queue nothing more
--   D. a second job for one (show, exhibitor) is refused by the unique index
--   E. the per-show switch: switched off, the last release queues nothing
--   F. the trigger function is not callable by an API role
--
-- MYK9-2426 (the email sends by itself):
--   B. the queued jobs are automatic (auto_send) and due five quiet minutes ahead
--   J. cutover: a manual `ready` row and a manual `failed` row become automatic and
--      `ready`, due at least five minutes after the conversion ran; a `sent` row is
--      untouched
--   K. a secretary on an older panel can neither skip nor edit an automatic job ("This
--      email now sends by itself"), and can still skip a manual one
--
-- Fixtures roll back.

begin;

insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000002076301', 'MYK9-2076 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000002076302', 'MYK9-2076 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002076301', 'draft'),
  ('00000000-0000-0000-0000-000002076312', 'MYK9-2076 Switched Off Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002076301', 'draft');
insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
  ('00000000-0000-0000-0000-000002076303', '00000000-0000-0000-0000-000002076302',
   'MYK9-2076 Trial', current_date, 'AKC', 'Scent Work'),
  ('00000000-0000-0000-0000-000002076313', '00000000-0000-0000-0000-000002076312',
   'MYK9-2076 Off Trial', current_date, 'AKC', 'Scent Work');
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000002076304', '00000000-0000-0000-0000-000002076303', 'Container Novice A', 'completed', 'Container', 'Novice', 'A'),
  ('00000000-0000-0000-0000-000002076305', '00000000-0000-0000-0000-000002076303', 'Interior Novice A', 'completed', 'Interior', 'Novice', 'A'),
  ('00000000-0000-0000-0000-000002076306', '00000000-0000-0000-0000-000002076303', 'Exterior Novice A', 'cancelled', 'Exterior', 'Novice', 'A'),
  ('00000000-0000-0000-0000-000002076307', '00000000-0000-0000-0000-000002076303', 'Buried Novice A', 'upcoming', 'Buried', 'Novice', 'A'),
  ('00000000-0000-0000-0000-000002076314', '00000000-0000-0000-0000-000002076313', 'Container Novice A', 'completed', 'Container', 'Novice', 'A');

insert into public.people (id, first_name, last_name, email) values
  ('00000000-0000-0000-0000-000002076321', 'Ada', 'Owner', 'ada@example.test'),
  ('00000000-0000-0000-0000-000002076322', 'Bo', 'Owner', 'bo@example.test'),
  ('00000000-0000-0000-0000-000002076323', 'Cy', 'Withdrew', 'cy@example.test'),
  ('00000000-0000-0000-0000-000002076325', 'Eve', 'Cancelled', 'eve@example.test');
insert into public.dogs (id, name, call_name, breed, owner_id) values
  ('00000000-0000-0000-0000-000002076331', 'Ada Dog One', 'One', 'Beagle', '00000000-0000-0000-0000-000002076321'),
  ('00000000-0000-0000-0000-000002076332', 'Ada Dog Two', 'Two', 'Beagle', '00000000-0000-0000-0000-000002076321'),
  ('00000000-0000-0000-0000-000002076333', 'Bo Dog', 'Bo', 'Beagle', '00000000-0000-0000-0000-000002076322'),
  ('00000000-0000-0000-0000-000002076334', 'Cy Dog', 'Cy', 'Beagle', '00000000-0000-0000-0000-000002076323'),
  ('00000000-0000-0000-0000-000002076336', 'Eve Dog', 'Eve', 'Beagle', '00000000-0000-0000-0000-000002076325');

alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000002076341', '00000000-0000-0000-0000-000002076331', '00000000-0000-0000-0000-000002076304', '00000000-0000-0000-0000-000002076302', '00000000-0000-0000-0000-000002076303', 'confirmed', '1', 1, 'no-status'),
  ('00000000-0000-0000-0000-000002076342', '00000000-0000-0000-0000-000002076332', '00000000-0000-0000-0000-000002076305', '00000000-0000-0000-0000-000002076302', '00000000-0000-0000-0000-000002076303', 'confirmed', '2', 1, 'no-status'),
  ('00000000-0000-0000-0000-000002076343', '00000000-0000-0000-0000-000002076333', '00000000-0000-0000-0000-000002076304', '00000000-0000-0000-0000-000002076302', '00000000-0000-0000-0000-000002076303', 'confirmed', '3', 2, 'no-status'),
  ('00000000-0000-0000-0000-000002076344', '00000000-0000-0000-0000-000002076334', '00000000-0000-0000-0000-000002076304', '00000000-0000-0000-0000-000002076302', '00000000-0000-0000-0000-000002076303', 'withdrawn', '4', 3, 'no-status'),
  ('00000000-0000-0000-0000-000002076345', '00000000-0000-0000-0000-000002076331', '00000000-0000-0000-0000-000002076314', '00000000-0000-0000-0000-000002076312', '00000000-0000-0000-0000-000002076313', 'confirmed', '1', 1, 'no-status'),
  ('00000000-0000-0000-0000-000002076347', '00000000-0000-0000-0000-000002076333', '00000000-0000-0000-0000-000002076306', '00000000-0000-0000-0000-000002076302', '00000000-0000-0000-0000-000002076303', 'confirmed', '6', 1, 'no-status'),
  ('00000000-0000-0000-0000-000002076348', '00000000-0000-0000-0000-000002076336', '00000000-0000-0000-0000-000002076306', '00000000-0000-0000-0000-000002076302', '00000000-0000-0000-0000-000002076303', 'confirmed', '7', 2, 'no-status');
alter table public.entries enable trigger trg_entries_require_dog_registration;
-- Set after the entries: adding an entry recomputes the class status.
update public.classes set status = 'cancelled' where id = '00000000-0000-0000-0000-000002076306';

create or replace function pg_temp.job_count(p_show uuid) returns integer
language sql as $$
  select count(*)::integer from public.show_lifecycle_email_jobs
   where show_id = p_show and step_type = 'results_available'
$$;

-- A
do $$
begin
  update public.classes set results_released_at = now() where id = '00000000-0000-0000-0000-000002076304';
  if pg_temp.job_count('00000000-0000-0000-0000-000002076302') <> 0 then
    raise exception 'FAIL A a job was queued while a class still waited for release';
  end if;
  raise notice 'PASS A no job while a class is still unreleased';
end $$;

-- B
do $$
declare
  v_count integer;
  v_job record;
begin
  update public.classes set results_released_at = now() where id = '00000000-0000-0000-0000-000002076305';
  v_count := pg_temp.job_count('00000000-0000-0000-0000-000002076302');
  if v_count <> 2 then
    raise exception 'FAIL B expected 2 jobs (Ada once, Bo once; cancelled/empty class, withdrawn dog ignored), found %', v_count;
  end if;
  select * into v_job from public.show_lifecycle_email_jobs
   where show_id = '00000000-0000-0000-0000-000002076302'
     and recipient_person_id = '00000000-0000-0000-0000-000002076321';
  if not v_job.auto_send
     or v_job.due_at < now() + interval '4 minutes 59 seconds'
     or v_job.due_at > now() + interval '5 minutes 1 second' then
    raise exception 'FAIL B the job is not automatic and five minutes out: auto_send %, due_at %, now %',
      v_job.auto_send, v_job.due_at, now();
  end if;
  if exists (select 1 from public.show_lifecycle_email_jobs
              where show_id = '00000000-0000-0000-0000-000002076302' and not auto_send) then
    raise exception 'FAIL B a results job was queued for manual review';
  end if;
  if v_job.status <> 'ready' or v_job.recipient_email <> 'ada@example.test'
     or v_job.subject <> 'Results from MYK9-2076 Show are ready'
     or position('https://myk9show.com/exhibitor/entries?showId=00000000-0000-0000-0000-000002076302' in v_job.body) = 0 then
    raise exception 'FAIL B the job is wrong: %', row_to_json(v_job);
  end if;
  if exists (select 1 from public.show_lifecycle_email_jobs
              where show_id = '00000000-0000-0000-0000-000002076302'
                and recipient_person_id = '00000000-0000-0000-0000-000002076323') then
    raise exception 'FAIL B an exhibitor whose only dog withdrew was queued';
  end if;
  if exists (select 1 from public.show_lifecycle_email_jobs
              where show_id = '00000000-0000-0000-0000-000002076302'
                and recipient_person_id = '00000000-0000-0000-0000-000002076325') then
    raise exception 'FAIL B an exhibitor whose only dog is in a cancelled class was queued';
  end if;
  raise notice 'PASS B the last release queues one job per exhibitor';
end $$;

-- C
do $$
begin
  update public.classes set results_released_at = null where id = '00000000-0000-0000-0000-000002076305';
  update public.classes set results_released_at = now() where id = '00000000-0000-0000-0000-000002076305';
  update public.show_lifecycle_email_jobs set status = 'dismissed', dismissed_at = now()
   where show_id = '00000000-0000-0000-0000-000002076302';
  update public.classes set results_released_at = null where id = '00000000-0000-0000-0000-000002076304';
  update public.classes set results_released_at = now() where id = '00000000-0000-0000-0000-000002076304';
  if pg_temp.job_count('00000000-0000-0000-0000-000002076302') <> 2 then
    raise exception 'FAIL C a redone release changed the number of jobs to %',
      pg_temp.job_count('00000000-0000-0000-0000-000002076302');
  end if;
  -- A dog entered after the email went: a later release still sends nothing.
  insert into public.people (id, first_name, last_name, email)
  values ('00000000-0000-0000-0000-000002076324', 'Di', 'Late', 'di@example.test');
  insert into public.dogs (id, name, call_name, breed, owner_id)
  values ('00000000-0000-0000-0000-000002076335', 'Di Dog', 'Di', 'Beagle', '00000000-0000-0000-0000-000002076324');
  alter table public.entries disable trigger trg_entries_require_dog_registration;
  insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order, check_in_status)
  values ('00000000-0000-0000-0000-000002076346', '00000000-0000-0000-0000-000002076335', '00000000-0000-0000-0000-000002076307',
          '00000000-0000-0000-0000-000002076302', '00000000-0000-0000-0000-000002076303', 'confirmed', '5', 1, 'no-status');
  alter table public.entries enable trigger trg_entries_require_dog_registration;
  update public.classes set results_released_at = now() where id = '00000000-0000-0000-0000-000002076307';
  if pg_temp.job_count('00000000-0000-0000-0000-000002076302') <> 2 then
    raise exception 'FAIL C a class released later queued a job (now %)',
      pg_temp.job_count('00000000-0000-0000-0000-000002076302');
  end if;
  raise notice 'PASS C undo and redo, and a later release, queue nothing more';
end $$;

-- D
do $$
declare v_step uuid;
begin
  select id into v_step from public.show_lifecycle_email_steps
   where show_id = '00000000-0000-0000-0000-000002076302' and step_type = 'results_available';
  begin
    insert into public.show_lifecycle_email_jobs
      (show_id, step_id, step_type, recipient_scope, recipient_person_id, recipient_email, idempotency_key)
    values
      ('00000000-0000-0000-0000-000002076302', v_step, 'results_available', 'show_recipient',
       '00000000-0000-0000-0000-000002076321', 'ada@example.test', 'myk9-2076-another-key');
    raise exception 'FAIL D a second results_available job for one exhibitor was accepted';
  exception when unique_violation then null;
  end;
  raise notice 'PASS D the unique index refuses a second job per (show, exhibitor)';
end $$;

-- E
do $$
begin
  update public.show_lifecycle_email_steps set is_enabled = false
   where show_id = '00000000-0000-0000-0000-000002076312' and step_type = 'results_available';
  update public.classes set results_released_at = now() where id = '00000000-0000-0000-0000-000002076314';
  if pg_temp.job_count('00000000-0000-0000-0000-000002076312') <> 0 then
    raise exception 'FAIL E a job was queued with the step switched off';
  end if;
  raise notice 'PASS E the per-show switch is honoured';
end $$;

-- F
do $$
begin
  if has_function_privilege('anon', 'public.queue_results_available_emails()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.queue_results_available_emails()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.queue_results_available_emails()', 'EXECUTE') then
    raise exception 'FAIL F an API role can execute queue_results_available_emails';
  end if;
  raise notice 'PASS F the producer is not callable by an API role';
end $$;

-- G, H: more shows (cancelling the last waiting class; switching the step on later)
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000002076362', 'MYK9-2076 Cancel Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002076301', 'draft'),
  ('00000000-0000-0000-0000-000002076372', 'MYK9-2076 Enable Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002076301', 'draft');
insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
  ('00000000-0000-0000-0000-000002076363', '00000000-0000-0000-0000-000002076362', 'Cancel Trial', current_date, 'AKC', 'Scent Work'),
  ('00000000-0000-0000-0000-000002076373', '00000000-0000-0000-0000-000002076372', 'Enable Trial', current_date, 'AKC', 'Scent Work');
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000002076364', '00000000-0000-0000-0000-000002076363', 'Container Novice A', 'completed', 'Container', 'Novice', 'A'),
  ('00000000-0000-0000-0000-000002076365', '00000000-0000-0000-0000-000002076363', 'Interior Novice A', 'upcoming', 'Interior', 'Novice', 'A'),
  ('00000000-0000-0000-0000-000002076374', '00000000-0000-0000-0000-000002076373', 'Container Novice A', 'completed', 'Container', 'Novice', 'A');
insert into public.people (id, first_name, last_name, email) values
  ('00000000-0000-0000-0000-000002076381', 'Fay', 'Stays', 'fay@example.test'),
  ('00000000-0000-0000-0000-000002076382', 'Gus', 'Cancelled', 'gus@example.test'),
  ('00000000-0000-0000-0000-000002076383', 'Hal', 'Later', 'hal@example.test');
insert into public.dogs (id, name, call_name, breed, owner_id) values
  ('00000000-0000-0000-0000-000002076391', 'Fay Dog', 'Fay', 'Beagle', '00000000-0000-0000-0000-000002076381'),
  ('00000000-0000-0000-0000-000002076392', 'Gus Dog', 'Gus', 'Beagle', '00000000-0000-0000-0000-000002076382'),
  ('00000000-0000-0000-0000-000002076393', 'Hal Dog', 'Hal', 'Beagle', '00000000-0000-0000-0000-000002076383');
alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000002076394', '00000000-0000-0000-0000-000002076391', '00000000-0000-0000-0000-000002076364', '00000000-0000-0000-0000-000002076362', '00000000-0000-0000-0000-000002076363', 'confirmed', '1', 1, 'no-status'),
  ('00000000-0000-0000-0000-000002076395', '00000000-0000-0000-0000-000002076392', '00000000-0000-0000-0000-000002076365', '00000000-0000-0000-0000-000002076362', '00000000-0000-0000-0000-000002076363', 'confirmed', '2', 1, 'no-status'),
  ('00000000-0000-0000-0000-000002076396', '00000000-0000-0000-0000-000002076393', '00000000-0000-0000-0000-000002076374', '00000000-0000-0000-0000-000002076372', '00000000-0000-0000-0000-000002076373', 'confirmed', '1', 1, 'no-status');
alter table public.entries enable trigger trg_entries_require_dog_registration;

do $$
begin
  update public.classes set results_released_at = now() where id = '00000000-0000-0000-0000-000002076364';
  if pg_temp.job_count('00000000-0000-0000-0000-000002076362') <> 0 then
    raise exception 'FAIL G queued while a class still waited';
  end if;
  update public.classes set status = 'cancelled' where id = '00000000-0000-0000-0000-000002076365';
  if pg_temp.job_count('00000000-0000-0000-0000-000002076362') <> 1
     or not exists (select 1 from public.show_lifecycle_email_jobs
                     where show_id = '00000000-0000-0000-0000-000002076362'
                       and recipient_person_id = '00000000-0000-0000-0000-000002076381') then
    raise exception 'FAIL G cancelling the last waiting class did not queue exactly Fay (found %)',
      pg_temp.job_count('00000000-0000-0000-0000-000002076362');
  end if;
  raise notice 'PASS G cancelling the last waiting class queues';
end $$;

do $$
begin
  update public.show_lifecycle_email_steps set is_enabled = false
   where show_id = '00000000-0000-0000-0000-000002076372' and step_type = 'results_available';
  update public.classes set results_released_at = now() where id = '00000000-0000-0000-0000-000002076374';
  if pg_temp.job_count('00000000-0000-0000-0000-000002076372') <> 0 then
    raise exception 'FAIL H queued with the step off';
  end if;
  update public.show_lifecycle_email_steps set is_enabled = true
   where show_id = '00000000-0000-0000-0000-000002076372' and step_type = 'results_available';
  if pg_temp.job_count('00000000-0000-0000-0000-000002076372') <> 1 then
    raise exception 'FAIL H switching the step on after every release did not queue (found %)',
      pg_temp.job_count('00000000-0000-0000-0000-000002076372');
  end if;
  raise notice 'PASS H switching the step on queues';
end $$;

-- I: a handler who does not own the dog is a recipient too, once, even with a dog of their own
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000002076402', 'MYK9-2076 Handler Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002076301', 'draft');
insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
  ('00000000-0000-0000-0000-000002076403', '00000000-0000-0000-0000-000002076402', 'Handler Trial', current_date, 'AKC', 'Scent Work');
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000002076404', '00000000-0000-0000-0000-000002076403', 'Container Novice A', 'completed', 'Container', 'Novice', 'A');
insert into public.people (id, first_name, last_name, email) values
  ('00000000-0000-0000-0000-000002076411', 'Ivy', 'Owner', 'ivy@example.test'),
  ('00000000-0000-0000-0000-000002076412', 'Jon', 'Handler', 'jon@example.test');
insert into public.dogs (id, name, call_name, breed, owner_id) values
  ('00000000-0000-0000-0000-000002076421', 'Ivy Dog', 'Ivy', 'Beagle', '00000000-0000-0000-0000-000002076411'),
  ('00000000-0000-0000-0000-000002076422', 'Jon Dog', 'Jon', 'Beagle', '00000000-0000-0000-0000-000002076412');
alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, handler_id, class_id, show_id, trial_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000002076431', '00000000-0000-0000-0000-000002076421', '00000000-0000-0000-0000-000002076412', '00000000-0000-0000-0000-000002076404', '00000000-0000-0000-0000-000002076402', '00000000-0000-0000-0000-000002076403', 'confirmed', '1', 1, 'no-status'),
  ('00000000-0000-0000-0000-000002076432', '00000000-0000-0000-0000-000002076422', null, '00000000-0000-0000-0000-000002076404', '00000000-0000-0000-0000-000002076402', '00000000-0000-0000-0000-000002076403', 'confirmed', '2', 2, 'no-status');
alter table public.entries enable trigger trg_entries_require_dog_registration;

do $$
begin
  update public.classes set results_released_at = now() where id = '00000000-0000-0000-0000-000002076404';
  if pg_temp.job_count('00000000-0000-0000-0000-000002076402') <> 2
     or (select count(distinct recipient_person_id) from public.show_lifecycle_email_jobs
          where show_id = '00000000-0000-0000-0000-000002076402'
            and recipient_person_id in ('00000000-0000-0000-0000-000002076411', '00000000-0000-0000-0000-000002076412')) <> 2 then
    raise exception 'FAIL I expected exactly one job each for the owner and the handler (found %)',
      pg_temp.job_count('00000000-0000-0000-0000-000002076402');
  end if;
  raise notice 'PASS I the owner and a different handler each get one job';
end $$;

-- J: the cutover converts manual rows the old producer queued (run here through the same
-- function the migration ran).
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000002076502', 'MYK9-2426 Cutover Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002076301', 'draft');
insert into public.people (id, first_name, last_name, email) values
  ('00000000-0000-0000-0000-000002076511', 'Kim', 'Ready', 'kim@example.test'),
  ('00000000-0000-0000-0000-000002076512', 'Lou', 'Failed', 'lou@example.test'),
  ('00000000-0000-0000-0000-000002076513', 'Mo', 'Sent', 'mo@example.test');
insert into public.show_lifecycle_email_jobs
  (id, show_id, step_id, step_type, status, recipient_scope, recipient_person_id, recipient_email,
   idempotency_key, due_at, auto_send, sent_at)
select v.id::uuid, '00000000-0000-0000-0000-000002076502', s.id, 'results_available', v.status,
       'show_recipient', v.person::uuid, v.email, 'myk9-2426-' || v.status, v.due_at, false,
       case when v.status = 'sent' then now() - interval '1 hour' end
  from public.show_lifecycle_email_steps s
 cross join (values
   ('00000000-0000-0000-0000-000002076521', 'ready', '00000000-0000-0000-0000-000002076511', 'kim@example.test', now() - interval '1 hour'),
   ('00000000-0000-0000-0000-000002076522', 'failed', '00000000-0000-0000-0000-000002076512', 'lou@example.test', now() + interval '1 hour'),
   ('00000000-0000-0000-0000-000002076523', 'sent', '00000000-0000-0000-0000-000002076513', 'mo@example.test', now() - interval '2 hours')
 ) as v(id, status, person, email, due_at)
 where s.show_id = '00000000-0000-0000-0000-000002076502' and s.step_type = 'results_available';

do $$
declare
  v_converted integer;
  v_ready record;
  v_failed record;
  v_sent record;
begin
  v_converted := public.convert_manual_results_available_jobs();
  select * into v_ready from public.show_lifecycle_email_jobs where id = '00000000-0000-0000-0000-000002076521';
  select * into v_failed from public.show_lifecycle_email_jobs where id = '00000000-0000-0000-0000-000002076522';
  select * into v_sent from public.show_lifecycle_email_jobs where id = '00000000-0000-0000-0000-000002076523';
  if v_converted < 2 then
    raise exception 'FAIL J the conversion reported % rows (expected at least the 2 fixtures)', v_converted;
  end if;
  if not v_ready.auto_send or v_ready.status <> 'ready' or v_ready.due_at < now() + interval '5 minutes' then
    raise exception 'FAIL J the manual ready row was not made automatic with five quiet minutes: %', row_to_json(v_ready);
  end if;
  if not v_failed.auto_send or v_failed.status <> 'ready' or v_failed.due_at <> now() + interval '1 hour' then
    raise exception 'FAIL J the manual failed row was not brought back ready and automatic (due_at kept): %', row_to_json(v_failed);
  end if;
  if v_sent.auto_send or v_sent.status <> 'sent' or v_sent.due_at <> now() - interval '2 hours' then
    raise exception 'FAIL J a sent row was changed: %', row_to_json(v_sent);
  end if;
  if exists (select 1 from public.show_lifecycle_email_jobs
              where step_type = 'results_available' and status in ('ready', 'failed') and not auto_send) then
    raise exception 'FAIL J a manual ready or failed results row survived the conversion';
  end if;
  if has_function_privilege('anon', 'public.convert_manual_results_available_jobs()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.convert_manual_results_available_jobs()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.convert_manual_results_available_jobs()', 'EXECUTE') then
    raise exception 'FAIL J an API role can execute convert_manual_results_available_jobs';
  end if;
  raise notice 'PASS J the cutover converts manual ready and failed rows and leaves sent ones';
end $$;

-- K: an older panel cannot skip or edit an automatic job; a manual job still skips.
insert into public.roles (name, description, is_system)
values ('secretary', 'MYK9-2426 fixture', true)
on conflict (name) do nothing;
insert into public.people (id, first_name, last_name, email) values
  ('00000000-0000-0000-0000-000002076611', 'Nan', 'Secretary', 'nan@example.test');
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
values ('00000000-0000-0000-0000-000002076601', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'nan@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
insert into public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
select '00000000-0000-0000-0000-000002076611', role.id, '00000000-0000-0000-0000-000002076301', true,
       '00000000-0000-0000-0000-000002076601'
  from public.roles as role where role.name = 'secretary';
insert into public.show_lifecycle_email_jobs
  (id, show_id, step_id, step_type, status, recipient_scope, recipient_email, idempotency_key, due_at)
select '00000000-0000-0000-0000-000002076621', '00000000-0000-0000-0000-000002076502', s.id, 'accepted',
       'ready', 'show_recipient', 'kim@example.test', 'myk9-2426-manual-accepted', now()
  from public.show_lifecycle_email_steps s
 where s.show_id = '00000000-0000-0000-0000-000002076502' and s.step_type = 'accepted';

do $$
declare
  v_job record;
  n integer;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002076601', true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-000002076601', 'role', 'authenticated')::text, true);

  -- Positive control: the secretary reaches the show's jobs and may skip a manual one.
  update public.show_lifecycle_email_jobs set status = 'skipped', skipped_at = now()
   where id = '00000000-0000-0000-0000-000002076621' and status in ('ready', 'failed');
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL K the secretary could not skip a manual job (% rows)', n;
  end if;

  begin
    update public.show_lifecycle_email_jobs set status = 'skipped', skipped_at = now()
     where id = '00000000-0000-0000-0000-000002076521' and status in ('ready', 'failed');
    raise exception 'FAIL K the secretary skipped an automatic job';
  exception when raise_exception then
    if sqlerrm <> 'This email now sends by itself' then raise; end if;
  end;
  begin
    update public.show_lifecycle_email_jobs set subject = 'edited', body = 'edited'
     where id = '00000000-0000-0000-0000-000002076521' and status in ('ready', 'failed');
    raise exception 'FAIL K the secretary edited an automatic job';
  exception when raise_exception then
    if sqlerrm <> 'This email now sends by itself' then raise; end if;
  end;
  reset role;

  select * into v_job from public.show_lifecycle_email_jobs where id = '00000000-0000-0000-0000-000002076521';
  if v_job.status <> 'ready' or v_job.skipped_at is not null or v_job.subject is not null then
    raise exception 'FAIL K the automatic job changed: %', row_to_json(v_job);
  end if;

  -- The server still records the outcome.
  update public.show_lifecycle_email_jobs set status = 'sent', sent_at = now()
   where id = '00000000-0000-0000-0000-000002076521';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL K the server could not mark the automatic job sent';
  end if;
  raise notice 'PASS K an automatic job is the server''s alone';
end $$;

rollback;
