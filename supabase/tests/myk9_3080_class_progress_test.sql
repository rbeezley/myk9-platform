-- MYK9-3080: get_my_entry_queue_places also returns the class's progress
-- (class_finished of class_total, class_claim_state) for the caller's own entries.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; the fixture rolls
-- back. A clean run prints PASS notices.
--
--   A. The counts use the class page's accounting: scratched/withdrawn/moved/absent-status,
--      pulled and soft-deleted rows are not expected; a scored run or an absent/excused/
--      disqualified/withdrawn result is finished. Another exhibitor's dogs are counted.
--   B. Any result counts alike: changing a finished run from qualified to disqualified
--      leaves the numbers unchanged.
--   C. class_claim_state: live while the class is active, set even for a dog that is not
--      waiting (in the ring), paper for a paper class, stale after 10 quiet minutes.
--   D. Only the caller's own entries come back, and nothing identifies another entry.
--   E. The result shape and ACL.

begin;

insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000003080001', 'MYK9-3080 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000003080002', 'MYK9-3080 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003080001', 'published');
insert into public.trials (id, show_id, name, date, registry_id) values
  ('00000000-0000-0000-0000-000003080003', '00000000-0000-0000-0000-000003080002',
   'MYK9-3080 Trial', current_date, 'AKC');

-- status_source 'manual': otherwise inserting entries re-derives each class back to 'upcoming'.
insert into public.classes (id, trial_id, name, status, ring_phase, scores_on_paper, status_source) values
  ('00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-000003080003', 'Phone', 'in_progress', null, false, 'manual'),
  ('00000000-0000-0000-0000-0000030800b0', '00000000-0000-0000-0000-000003080003', 'Paper', 'in_progress', null, true, 'manual');

insert into public.people (id, first_name, last_name, auth_user_id) values
  ('00000000-0000-0000-0000-000003080011', 'MYK9-3080', 'Owner', '00000000-0000-0000-0000-000003080101'),
  ('00000000-0000-0000-0000-000003080012', 'MYK9-3080', 'Stranger', '00000000-0000-0000-0000-000003080102');

create function pg_temp.fx_id(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' ||
    lpad(to_hex(('x' || substr(md5(k), 1, 8))::bit(32)::bigint), 12, '0'))::uuid
$$;

-- key, class, owner (o = caller, s = stranger), entry_status, check_in_status, scored, result, deleted
create temp table fx (
  k text, class_id uuid, owner_id uuid, entry_status text, check_in text,
  scored boolean, result text, deleted boolean
);
insert into fx values
  -- Phone class: expected = m1 m2 m3 m5 m8 (5); finished = m2 m3 m5 (3)
  ('m1', '00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-000003080011', 'confirmed', 'checked-in', false, 'pending', false),
  ('m2', '00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-000003080012', 'confirmed', 'completed', true, 'qualified', false),
  ('m3', '00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-000003080012', 'confirmed', 'completed', true, 'disqualified', false),
  ('m4', '00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-000003080012', 'withdrawn', 'checked-in', false, 'pending', false),
  ('m5', '00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-000003080012', 'confirmed', 'checked-in', false, 'excused', false),
  ('m6', '00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-000003080012', 'confirmed', 'pulled', false, 'pending', false),
  ('m7', '00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-000003080012', 'confirmed', 'checked-in', false, 'pending', true),
  ('m8', '00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-000003080012', 'confirmed', 'checked-in', false, 'pending', false),
  -- Paper class: one own dog, one stranger
  ('p1', '00000000-0000-0000-0000-0000030800b0', '00000000-0000-0000-0000-000003080011', 'confirmed', 'checked-in', false, 'pending', false),
  ('p2', '00000000-0000-0000-0000-0000030800b0', '00000000-0000-0000-0000-000003080012', 'confirmed', 'completed', true, 'qualified', false);

insert into public.dogs (id, name, call_name, breed, owner_id)
select pg_temp.fx_id('d-' || k), 'MYK9-3080 ' || k, k, 'Beagle', owner_id from fx;
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select pg_temp.fx_id('d-' || k), 'AKC (American Kennel Club)', 'SR3080' || k, true from fx;
-- inserted unscored and live; scores, results and deletion are applied below
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, payment_status,
  entry_fee, armband, run_order, check_in_status)
select pg_temp.fx_id('e-' || k), pg_temp.fx_id('d-' || k), class_id,
  '00000000-0000-0000-0000-000003080002', '00000000-0000-0000-0000-000003080003',
  entry_status, 'pending', 25, (200 + row_number() over (order by k))::text,
  row_number() over (partition by class_id order by k), check_in
from fx;
update public.entries e set is_scored = true, result_status = f.result, search_time_seconds = 30
  from fx f where e.id = pg_temp.fx_id('e-' || f.k) and f.scored;
update public.entries e set result_status = f.result
  from fx f where e.id = pg_temp.fx_id('e-' || f.k) and not f.scored and f.result <> 'pending';
update public.entries e set deleted_at = now()
  from fx f where e.id = pg_temp.fx_id('e-' || f.k) and f.deleted;

-- fresh activity, class started a minute ago: the claim is live
delete from private.class_ring_activity
 where class_id in ('00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-0000030800b0');
insert into private.class_ring_activity (class_id, last_activity_at)
values ('00000000-0000-0000-0000-0000030800a0', now() - interval '1 minute'),
       ('00000000-0000-0000-0000-0000030800b0', now() - interval '1 minute');
update public.classes set actual_start_time = now() - interval '5 minutes'
 where id in ('00000000-0000-0000-0000-0000030800a0', '00000000-0000-0000-0000-0000030800b0');

create function pg_temp.progress_as(ids uuid[], caller_sub text default '00000000-0000-0000-0000-000003080101')
returns jsonb language plpgsql as $$
declare
  result jsonb;
begin
  perform set_config('request.jwt.claim.sub', caller_sub, true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', caller_sub, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select coalesce(jsonb_object_agg(p.entry_id::text,
           jsonb_build_array(p.class_finished, p.class_total, p.class_claim_state)), '{}'::jsonb)
    into result
    from public.get_my_entry_queue_places(ids) p;
  reset role;
  return result;
exception when others then
  reset role;
  raise;
end;
$$;

-- A. the class page's accounting
do $$
declare
  got jsonb := pg_temp.progress_as(array[pg_temp.fx_id('e-m1')]);
begin
  if got -> pg_temp.fx_id('e-m1')::text is distinct from '[3, 5, "live"]'::jsonb then
    raise exception 'FAIL A expected 3 of 5 live, got %', got;
  end if;
  raise notice 'PASS A 3 of 5: withdrawn, pulled and deleted rows are not expected; absent/excused/DQ/scored are finished';
end $$;

-- B. a finished run counts the same whatever its result
do $$
declare
  before_ jsonb := pg_temp.progress_as(array[pg_temp.fx_id('e-m1')]);
  after_ jsonb;
begin
  update public.entries set result_status = 'disqualified'
   where id = pg_temp.fx_id('e-m2');
  after_ := pg_temp.progress_as(array[pg_temp.fx_id('e-m1')]);
  if after_ is distinct from before_ then
    raise exception 'FAIL B the result changed the number: % vs %', before_, after_;
  end if;
  update public.entries set result_status = 'qualified' where id = pg_temp.fx_id('e-m2');
  raise notice 'PASS B qualified <-> disqualified leaves the count alone';
end $$;

-- C. the class claim: paper, in the ring (not waiting), stale
do $$
declare
  got jsonb;
begin
  got := pg_temp.progress_as(array[pg_temp.fx_id('e-p1')]);
  if got -> pg_temp.fx_id('e-p1')::text is distinct from '[1, 2, "paper"]'::jsonb then
    raise exception 'FAIL C paper class: %', got;
  end if;

  -- the own dog goes into the ring: no place, but the class claim is still answered
  update public.entries set is_in_ring = true, check_in_status = 'in-ring'
   where id = pg_temp.fx_id('e-m1');
  got := pg_temp.progress_as(array[pg_temp.fx_id('e-m1')]);
  if got -> pg_temp.fx_id('e-m1')::text is distinct from '[3, 5, "live"]'::jsonb then
    raise exception 'FAIL C dog in the ring still gets the class claim: %', got;
  end if;

  update private.class_ring_activity set last_activity_at = now() - interval '11 minutes'
   where class_id = '00000000-0000-0000-0000-0000030800a0';
  update public.classes set actual_start_time = now() - interval '2 hours'
   where id = '00000000-0000-0000-0000-0000030800a0';
  got := pg_temp.progress_as(array[pg_temp.fx_id('e-m1')]);
  if got -> pg_temp.fx_id('e-m1')::text is distinct from '[3, 5, "stale"]'::jsonb then
    raise exception 'FAIL C quiet class: %', got;
  end if;
  raise notice 'PASS C live, paper and stale class claims (also for a dog in the ring)';
end $$;

-- D. only the caller's own entries come back
do $$
declare
  got jsonb := pg_temp.progress_as(array[pg_temp.fx_id('e-m1'), pg_temp.fx_id('e-m2'), pg_temp.fx_id('e-p2')]);
begin
  if got ? pg_temp.fx_id('e-m2')::text or got ? pg_temp.fx_id('e-p2')::text then
    raise exception 'FAIL D another exhibitor''s entry came back: %', got;
  end if;
  if (select count(*) from jsonb_object_keys(got)) <> 1 then
    raise exception 'FAIL D expected only the own entry: %', got;
  end if;
  raise notice 'PASS D only own entries are returned';
end $$;

-- E. shape and ACL
do $$
begin
  if pg_get_function_result('public.get_my_entry_queue_places(uuid[])'::regprocedure)
       <> 'TABLE(entry_id uuid, place integer, claim_state text, class_finished integer, class_total integer, class_claim_state text)' then
    raise exception 'FAIL E shape: %',
      pg_get_function_result('public.get_my_entry_queue_places(uuid[])'::regprocedure);
  end if;
  if has_function_privilege('anon', 'public.get_my_entry_queue_places(uuid[])', 'EXECUTE')
     or has_function_privilege('public', 'public.get_my_entry_queue_places(uuid[])', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_my_entry_queue_places(uuid[])', 'EXECUTE') then
    raise exception 'FAIL E get_my_entry_queue_places ACL';
  end if;
  if has_function_privilege('anon', 'private.class_progress_for_classes(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'private.class_progress_for_classes(uuid[])', 'EXECUTE') then
    raise exception 'FAIL E the internal progress function must stay closed';
  end if;
  raise notice 'PASS E shape and ACL';
end $$;

rollback;
