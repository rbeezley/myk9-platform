-- MYK9-3684: an ASCA dog needs no registration number to compete (rules 15.1.3).
-- AKC and UKC are unchanged. The same numberless dog is entered in one class of
-- each registry. Run with psql -X -v ON_ERROR_STOP=1 against a migrated local
-- database; everything rolls back.

begin;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000036840001', 'MYK9-3684 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values
  ('00000000-0000-0000-0000-000036840002', 'MYK9-3684 ASCA Show', 'ASCA',
    current_date, current_date, '00000000-0000-0000-0000-000036840001', 'published'),
  ('00000000-0000-0000-0000-000036840003', 'MYK9-3684 AKC Show', 'AKC',
    current_date, current_date, '00000000-0000-0000-0000-000036840001', 'published'),
  ('00000000-0000-0000-0000-000036840004', 'MYK9-3684 UKC Show', 'UKC',
    current_date, current_date, '00000000-0000-0000-0000-000036840001', 'published');
insert into public.trials (id, show_id, name, date, registry_id, trial_type)
values
  ('00000000-0000-0000-0000-0000368400a1', '00000000-0000-0000-0000-000036840002',
    'MYK9-3684 ASCA', current_date, 'ASCA', 'scent_work'),
  ('00000000-0000-0000-0000-0000368400a2', '00000000-0000-0000-0000-000036840003',
    'MYK9-3684 AKC', current_date, 'AKC', 'scent_work'),
  ('00000000-0000-0000-0000-0000368400a3', '00000000-0000-0000-0000-000036840004',
    'MYK9-3684 UKC', current_date, 'UKC', 'scent_work');
insert into public.classes (id, trial_id, name, element, level, status)
values
  ('00000000-0000-0000-0000-0000368400c1', '00000000-0000-0000-0000-0000368400a1',
    'MYK9-3684 ASCA Class', 'Vehicles', 'Novice', 'upcoming'),
  ('00000000-0000-0000-0000-0000368400c2', '00000000-0000-0000-0000-0000368400a2',
    'MYK9-3684 AKC Class', 'Containers', 'Novice', 'upcoming'),
  ('00000000-0000-0000-0000-0000368400c3', '00000000-0000-0000-0000-0000368400a3',
    'MYK9-3684 UKC Class', 'Interior', 'Novice', 'upcoming');

insert into public.people (id, first_name, last_name)
values ('00000000-0000-0000-0000-000036840011', 'MYK9-3684', 'Owner');
insert into public.dogs (id, name, call_name, breed, owner_id)
values ('00000000-0000-0000-0000-000036840021', 'MYK9-3684 Dog', 'Nix', 'Beagle',
  '00000000-0000-0000-0000-000036840011');

-- 1. A caller who manages nothing may enter the ASCA class, not the others.
--    No JWT here, so can_manage_trial() is false.
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
  payment_status, entry_fee, armband, run_order, check_in_status)
values ('00000000-0000-0000-0000-000036840031', '00000000-0000-0000-0000-000036840021',
  '00000000-0000-0000-0000-0000368400c1', '00000000-0000-0000-0000-000036840002',
  '00000000-0000-0000-0000-0000368400a1', 'confirmed', 'pending', 25, '101', 1, 'checked-in');

do $$
declare
  other record;
begin
  for other in
    select * from (values
      ('00000000-0000-0000-0000-000036840032'::uuid, '00000000-0000-0000-0000-0000368400c2'::uuid,
       '00000000-0000-0000-0000-000036840003'::uuid, '00000000-0000-0000-0000-0000368400a2'::uuid),
      ('00000000-0000-0000-0000-000036840033'::uuid, '00000000-0000-0000-0000-0000368400c3'::uuid,
       '00000000-0000-0000-0000-000036840004'::uuid, '00000000-0000-0000-0000-0000368400a3'::uuid)
    ) as t(entry_id, class_id, show_id, trial_id)
  loop
    begin
      insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
        payment_status, entry_fee, armband, run_order, check_in_status)
      values (other.entry_id, '00000000-0000-0000-0000-000036840021', other.class_id,
        other.show_id, other.trial_id, 'confirmed', 'pending', 25, '101', 1, 'checked-in');
      raise exception 'FAIL a numberless dog entered class %', other.class_id;
    exception when check_violation then
      null;
    end;
  end loop;
  raise notice 'PASS only ASCA accepts a numberless dog from a non-manager';
end;
$$;

-- Held AKC and UKC entries arrive through a manager; write them with the trigger off.
alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
  payment_status, entry_fee, armband, run_order, check_in_status)
values
  ('00000000-0000-0000-0000-000036840032', '00000000-0000-0000-0000-000036840021',
    '00000000-0000-0000-0000-0000368400c2', '00000000-0000-0000-0000-000036840003',
    '00000000-0000-0000-0000-0000368400a2', 'confirmed', 'pending', 25, '101', 1, 'checked-in'),
  ('00000000-0000-0000-0000-000036840033', '00000000-0000-0000-0000-000036840021',
    '00000000-0000-0000-0000-0000368400c3', '00000000-0000-0000-0000-000036840004',
    '00000000-0000-0000-0000-0000368400a3', 'confirmed', 'pending', 25, '101', 1, 'checked-in');
alter table public.entries enable trigger trg_entries_require_dog_registration;

-- 2. Held verdict, run-order place and the Before-trial packet.
do $$
declare
  got record;
begin
  for got in
    select e.id, t.registry_id,
           public.entry_awaiting_registration_number(
             e.dog_id, e.class_id, e.entry_status, e.deleted_at) as held,
           exists (select 1 from public.entry_queue_places_for_classes(array[e.class_id]) q
                    where q.entry_id = e.id) as placed,
           exists (select 1
                     from jsonb_array_elements(
                            public.emergency_packet_input(e.show_id) -> 'entries') p
                    where (p ->> 'id')::uuid = e.id) as in_packet
      from public.entries e
      join public.trials t on t.id = e.trial_id
     where e.dog_id = '00000000-0000-0000-0000-000036840021'
  loop
    if got.held <> (got.registry_id <> 'ASCA')
       or got.placed = got.held
       or got.in_packet = got.held then
      raise exception 'FAIL % entry: held %, placed %, in packet %',
        got.registry_id, got.held, got.placed, got.in_packet;
    end if;
  end loop;
  raise notice 'PASS ASCA entry runs and prints; AKC and UKC stay held';
end;
$$;

-- 3. The ASCA entry takes a score; the AKC one still refuses it.
update public.entries
   set is_scored = true, result_status = 'qualified', search_time_seconds = 42
 where id = '00000000-0000-0000-0000-000036840031';

do $$
begin
  begin
    update public.entries
       set is_scored = true, result_status = 'qualified', search_time_seconds = 42
     where id = '00000000-0000-0000-0000-000036840032';
    raise exception 'FAIL a held AKC entry was scored';
  exception when check_violation then
    null;
  end;
  if not (select is_scored from public.entries
           where id = '00000000-0000-0000-0000-000036840031') then
    raise exception 'FAIL the ASCA score did not save';
  end if;
  raise notice 'PASS ASCA entry is scored; AKC is refused';
end;
$$;

rollback;
