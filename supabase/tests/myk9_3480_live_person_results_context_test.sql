-- MYK9-3480: the results context and hide-count reads require a live person. Each read is
-- asserted before the soft delete too, so a fixture that never granted anything cannot pass.
--
-- Fixtures roll back. Runs only in CI.

begin;

insert into public.people (id, first_name, last_name, auth_user_id) values
  ('00000000-0000-0000-0000-000003480011', 'Judy', 'Judge', '00000000-0000-0000-0000-000003480101'),
  ('00000000-0000-0000-0000-000003480012', 'Plain', 'Owner', '00000000-0000-0000-0000-000003480102');
insert into public.clubs (id, name) values
  ('00000000-0000-0000-0000-000003480021', 'MYK9-3480 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000003480031', 'MYK9-3480 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003480021', 'published');
insert into public.trials (id, show_id, name, date) values
  ('00000000-0000-0000-0000-000003480041', '00000000-0000-0000-0000-000003480031', 'Trial', current_date);
insert into public.classes (id, trial_id, name, status, num_hides) values
  ('00000000-0000-0000-0000-000003480051', '00000000-0000-0000-0000-000003480041',
   'Container', 'in_progress', 2);
insert into public.dogs (id, name, call_name, breed, owner_id) values
  ('00000000-0000-0000-0000-000003480061', 'Dog', 'Dog', 'Beagle', '00000000-0000-0000-0000-000003480012');
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
values ('00000000-0000-0000-0000-000003480061', 'AKC (American Kennel Club)', 'SR34800001', true);
insert into public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, payment_status, entry_fee,
  is_scored, result_status, search_time_seconds
) values
  ('00000000-0000-0000-0000-000003480071', '00000000-0000-0000-0000-000003480061',
   '00000000-0000-0000-0000-000003480051', '00000000-0000-0000-0000-000003480031',
   '00000000-0000-0000-0000-000003480041', '00000000-0000-0000-0000-000003480012',
   'confirmed', 'paid', 25, true, 'qualified', 42);
insert into public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at) values
  ('00000000-0000-0000-0000-000003480011', '00000000-0000-0000-0000-000003480031',
   '00000000-0000-0000-0000-000003480041', '00000000-0000-0000-0000-000003480051', 'confirmed', now());

create or replace function pg_temp.reads() returns text language sql as $$
  select format('context=%s results=%s hides=%s batched=%s',
    (select count(*) from private.entry_results_caller_context() c
      where '00000000-0000-0000-0000-000003480051'::uuid = any(c.assigned_class_ids)),
    (select count(*) from public.view_authenticated_entry_results v
      where v.id = '00000000-0000-0000-0000-000003480071' and v.search_time_seconds = 42),
    (select count(*) from public.get_show_class_hide_counts('00000000-0000-0000-0000-000003480031')),
    (select count(*) from public.get_shows_class_hide_counts(
       array['00000000-0000-0000-0000-000003480031'::uuid])));
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003480101', true),
       set_config('request.jwt.claims',
         '{"sub": "00000000-0000-0000-0000-000003480101", "role": "authenticated"}', true);

do $$
declare
  v_reads text := pg_temp.reads();
begin
  if v_reads <> 'context=1 results=1 hides=1 batched=1' then
    raise exception 'FAIL A the assigned judge should read all four: %', v_reads;
  end if;
  raise notice 'PASS A';
end;
$$;

-- The incremental read: a delete or restore must move the caller's access epoch past a watermark
-- taken before it, or a phone keeps what it already downloaded. This judge holds no user_roles row,
-- so nothing else moves it.
create temp table watermark_3480 (since timestamptz);
insert into watermark_3480 select clock_timestamp();

update public.people set deleted_at = now()
 where id = '00000000-0000-0000-0000-000003480011';

do $$
declare
  v_reads text;
begin
  if not exists (select 1 from public.judge_assignments
                  where person_id = '00000000-0000-0000-0000-000003480011'
                    and status = 'confirmed') then
    raise exception 'FAIL B fixture: the soft delete dropped the assignment';
  end if;
  v_reads := pg_temp.reads();
  if v_reads <> 'context=0 results=0 hides=0 batched=0' then
    raise exception 'FAIL B a deleted person still reads: %', v_reads;
  end if;
  raise notice 'PASS B';
end;
$$;

do $$
declare
  v_since timestamptz := (select since from watermark_3480);
begin
  if private.entry_results_caller_access_epoch() is null
     or private.entry_results_caller_access_epoch() <= v_since then
    raise exception 'FAIL C the soft delete did not move the access epoch';
  end if;
  if public.entry_results_caller_has_no_show_access('00000000-0000-0000-0000-000003480031')
       is distinct from true then
    raise exception 'FAIL C the cached rows of this show are not reported as removable';
  end if;
  raise notice 'PASS C';
end;
$$;

update watermark_3480 set since = clock_timestamp();
-- The probe reads the watermark at millisecond resolution, rounded up.
select pg_sleep(0.01);
update public.people set deleted_at = null
 where id = '00000000-0000-0000-0000-000003480011';

do $$
declare
  v_since timestamptz := (select since from watermark_3480);
begin
  if private.entry_results_caller_access_epoch() <= v_since then
    raise exception 'FAIL D the restore did not move the access epoch';
  end if;
  if not exists (select 1 from public.view_authenticated_entry_results v
                  where v.id = '00000000-0000-0000-0000-000003480071' and v.updated_at > v_since)
     or (select q.changed from public.entry_results_changed_since(
           '00000000-0000-0000-0000-000003480031', v_since) q)
          is distinct from true then
    raise exception 'FAIL D the restored judge would not re-read the row';
  end if;
  raise notice 'PASS D';
end;
$$;

rollback;
