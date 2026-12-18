-- MYK9-3209: the three email cron jobs call their Edge Function only when work is waiting.
--
--   A. entry_confirmation_work_waiting: true for an accepted, armbanded, unsent entry on a live
--      show; false once sent, when the entry is not accepted, has no armband, is deleted, or the
--      show is a draft or long over
--   B. exhibitor_reminder_work_waiting: true for a pending reminder on a show starting within 4
--      days; false for a show starting later, a sent reminder, or a draft show
--   C. lifecycle_drain_work_waiting: true for a due, automatic, unleased ready job and for a held
--      entry_changed job; false for a future job, a leased job, or a job waiting on retry_at
--
-- Fixtures roll back. The test deletes nothing it did not insert; "false" assertions only hold
-- on a database with no other waiting work, so each case also checks its own fixture by flipping
-- exactly one field and comparing against a count restricted to the fixture show.

begin;

insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000003209001', 'MYK9-3209 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status, venue_name, address, city) values
  ('00000000-0000-0000-0000-000003209002', 'MYK9-3209 Show', 'AKC', current_date + 2, current_date + 3,
   '00000000-0000-0000-0000-000003209001', 'published', 'Old Barn', '1 Old Road', 'Oldtown');
insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
  ('00000000-0000-0000-0000-000003209003', '00000000-0000-0000-0000-000003209002', 'MYK9-3209 Trial', current_date + 2, 'AKC', 'Scent Work');
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000003209004', '00000000-0000-0000-0000-000003209003', 'Container Novice A', 'upcoming', 'Container', 'Novice', 'A');
insert into public.people (id, first_name, last_name, email) values
  ('00000000-0000-0000-0000-000003209021', 'Ada', 'Owner', 'ada3209@example.test');
insert into public.dogs (id, name, call_name, breed, owner_id) values
  ('00000000-0000-0000-0000-000003209031', 'Ada Dog', 'Ada', 'Beagle', '00000000-0000-0000-0000-000003209021');

alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000003209041', '00000000-0000-0000-0000-000003209031', '00000000-0000-0000-0000-000003209004', '00000000-0000-0000-0000-000003209002', '00000000-0000-0000-0000-000003209003', null, 'confirmed', '1', 1, 'no-status');
alter table public.entries enable trigger trg_entries_require_dog_registration;

-- update_entries_updated_at would overwrite the backdated updated_at the quiet-window cases set.
alter table public.entries disable trigger update_entries_updated_at;

-- Park every other waiting row out of the way inside this transaction so the functions see only
-- the fixture.
update public.entries set confirmation_email_sent_at = now()
 where id <> '00000000-0000-0000-0000-000003209041' and confirmation_email_sent_at is null;
update public.entries set reminder_email_status = 'sent'
 where id <> '00000000-0000-0000-0000-000003209041' and reminder_email_status in ('pending', 'failed');
update public.show_lifecycle_email_jobs set status = 'skipped', skipped_at = now()
 where status in ('ready', 'held');

do $$
declare
  v_entry uuid := '00000000-0000-0000-0000-000003209041';
  v_show uuid := '00000000-0000-0000-0000-000003209002';
begin
  -- A. entry confirmations
  update public.entries set confirmation_email_sent_at = null, confirmation_email_status = 'pending',
         confirmation_claimed_until = null, reminder_email_status = 'pending', updated_at = now() - interval '1 hour'
   where id = v_entry;
  if not private.entry_confirmation_work_waiting() then
    raise exception 'FAIL A.1 an accepted, armbanded, unsent entry should be work';
  end if;
  update public.entries set updated_at = now() where id = v_entry;
  if private.entry_confirmation_work_waiting() then
    raise exception 'FAIL A.1b an entry changed a moment ago is inside the quiet window';
  end if;
  update public.entries set confirmation_email_status = 'failed', updated_at = now() - interval '1 hour' where id = v_entry;
  if private.entry_confirmation_work_waiting() then
    raise exception 'FAIL A.1c a failed entry waits for the daily run';
  end if;
  update public.entries set confirmation_email_status = 'pending', armband = null where id = v_entry;
  if private.entry_confirmation_work_waiting() then
    raise exception 'FAIL A.2 an entry with no armband is not work';
  end if;
  update public.entries set armband = '1', confirmation_email_sent_at = now(), updated_at = now() - interval '1 hour' where id = v_entry;
  if private.entry_confirmation_work_waiting() then
    raise exception 'FAIL A.3 a sent confirmation is not work';
  end if;
  update public.entries set confirmation_email_sent_at = null, deleted_at = now(), updated_at = now() - interval '1 hour' where id = v_entry;
  if private.entry_confirmation_work_waiting() then
    raise exception 'FAIL A.4 a deleted entry is not work';
  end if;
  update public.entries set deleted_at = null where id = v_entry;
  update public.shows set status = 'draft' where id = v_show;
  if private.entry_confirmation_work_waiting() then
    raise exception 'FAIL A.5 a draft show is not work';
  end if;
  -- A trigger derives the show's dates from its trials, so move the trial.
  update public.trials set date = current_date - 10 where id = '00000000-0000-0000-0000-000003209003';
  update public.shows set status = 'published', start_date = current_date - 10, end_date = current_date - 10 where id = v_show;
  if private.entry_confirmation_work_waiting() then
    raise exception 'FAIL A.6 a long-over show is not work';
  end if;
  raise notice 'PASS A entry confirmation question';

  -- B. exhibitor reminders
  update public.trials set date = current_date + 2 where id = '00000000-0000-0000-0000-000003209003';
  update public.shows set status = 'published', start_date = current_date + 2, end_date = current_date + 2 where id = v_show;
  if not private.exhibitor_reminder_work_waiting() then
    raise exception 'FAIL B.1 a pending reminder two days out should be work';
  end if;
  update public.trials set date = current_date + 9 where id = '00000000-0000-0000-0000-000003209003';
  update public.shows set start_date = current_date + 9, end_date = current_date + 9 where id = v_show;
  if private.exhibitor_reminder_work_waiting() then
    raise exception 'FAIL B.2 a show nine days out is not reminder work';
  end if;
  update public.trials set date = current_date + 2 where id = '00000000-0000-0000-0000-000003209003';
  update public.shows set start_date = current_date + 2, end_date = current_date + 2 where id = v_show;
  update public.entries set reminder_email_status = 'sent' where id = v_entry;
  if private.exhibitor_reminder_work_waiting() then
    raise exception 'FAIL B.3 a sent reminder is not work';
  end if;
  update public.entries set reminder_email_status = 'failed' where id = v_entry;
  if not private.exhibitor_reminder_work_waiting() then
    raise exception 'FAIL B.4 a failed reminder is retried, so it is work';
  end if;
  update public.shows set status = 'draft' where id = v_show;
  if private.exhibitor_reminder_work_waiting() then
    raise exception 'FAIL B.5 a draft show is not reminder work';
  end if;
  raise notice 'PASS B exhibitor reminder question';
end $$;

-- C. the show-change drain
do $$
declare
  v_job uuid;
begin
  -- Earlier entry updates may have queued held or ready jobs; clear them so C starts empty.
  update public.show_lifecycle_email_jobs set status = 'skipped', skipped_at = now() where status in ('ready', 'held');
  if private.lifecycle_drain_work_waiting() then
    raise exception 'FAIL C.0 no ready or held jobs should mean no work';
  end if;
  update public.shows set status = 'published' where id = '00000000-0000-0000-0000-000003209002';
  -- The show edit trigger may have queued a job; read what exists for the fixture show.
  update public.shows set address = '2 New Road' where id = '00000000-0000-0000-0000-000003209002';
  select id into v_job from public.show_lifecycle_email_jobs
   where show_id = '00000000-0000-0000-0000-000003209002' and status = 'ready' and auto_send limit 1;
  if v_job is null then
    raise exception 'FAIL C.setup the fixture show edit queued no automatic show_changed job';
  end if;
  update public.show_lifecycle_email_jobs set due_at = now() - interval '1 minute', claimed_until = null, retry_at = null where id = v_job;
  if not private.lifecycle_drain_work_waiting() then
    raise exception 'FAIL C.1 a due, unleased, automatic job should be work';
  end if;
  update public.show_lifecycle_email_jobs set due_at = now() + interval '1 hour' where id = v_job;
  if private.lifecycle_drain_work_waiting() then
    raise exception 'FAIL C.2 a future job is not work';
  end if;
  update public.show_lifecycle_email_jobs set due_at = now() - interval '1 minute', claimed_until = now() + interval '5 minutes' where id = v_job;
  if private.lifecycle_drain_work_waiting() then
    raise exception 'FAIL C.3 a leased job is not work';
  end if;
  update public.show_lifecycle_email_jobs set claimed_until = null, retry_at = now() + interval '5 minutes' where id = v_job;
  if private.lifecycle_drain_work_waiting() then
    raise exception 'FAIL C.4 a job waiting on retry_at is not work';
  end if;
  update public.show_lifecycle_email_jobs set retry_at = null, status = 'held', step_type = 'entry_changed' where id = v_job;
  if not private.lifecycle_drain_work_waiting() then
    raise exception 'FAIL C.5 a held entry_changed job is released by the drain, so it is work';
  end if;
  raise notice 'PASS C show-change drain question';
end $$;

alter table public.entries enable trigger update_entries_updated_at;

rollback;
