-- MYK9-2378: public.classes refuses a second live class with the same element, level and
-- section in one trial (trg_classes_reject_duplicate_in_trial).
--
-- Sections:
--   A. an insert that duplicates a live class is refused (23505, plain message, hint)
--   B. a different section, level, element or trial is allowed; a deleted twin does not count
--   C. changing a class into a duplicate is refused
--   D. undeleting a class into a duplicate is refused
--   E. an unrelated update on an already-duplicated pair is allowed
-- Fixtures roll back.

begin;

insert into public.clubs (id, name) values
  ('00000000-0000-0000-0000-000023780020', 'MYK9-2378 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000023780021', 'MYK9-2378 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000023780020', 'published');
insert into public.trials (id, show_id, name, date, registry_id) values
  ('00000000-0000-0000-0000-000023780022', '00000000-0000-0000-0000-000023780021',
   'MYK9-2378 Trial 1', current_date, 'AKC'),
  ('00000000-0000-0000-0000-000023780023', '00000000-0000-0000-0000-000023780021',
   'MYK9-2378 Trial 2', current_date, 'AKC');

insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000023780030', '00000000-0000-0000-0000-000023780022',
   'Interior Advanced', 'upcoming', 'Interior', 'Advanced', null);

-- A
do $$
begin
  begin
    insert into public.classes (id, trial_id, name, status, element, level, section) values
      ('00000000-0000-0000-0000-000023780031', '00000000-0000-0000-0000-000023780022',
       'Interior Advanced', 'upcoming', 'Interior', 'Advanced', null);
    raise exception 'FAIL A a duplicate class was inserted';
  exception when unique_violation then
    if sqlerrm <> 'Interior Advanced is already in this trial.' then
      raise exception 'FAIL A unexpected message: %', sqlerrm;
    end if;
    raise notice 'PASS A a duplicate insert is refused with the plain message';
  end;
  begin
    insert into public.classes (id, trial_id, name, status, element, level, section) values
      ('00000000-0000-0000-0000-000023780032', '00000000-0000-0000-0000-000023780022',
       'interior advanced', 'upcoming', ' interior ', 'advanced', '');
    raise exception 'FAIL A a case/space variant was inserted';
  exception when unique_violation then
    raise notice 'PASS A a case, space and empty-section variant is refused';
  end;
end $$;

-- B
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000023780033', '00000000-0000-0000-0000-000023780022',
   'Interior Advanced A', 'upcoming', 'Interior', 'Advanced', 'A'),
  ('00000000-0000-0000-0000-000023780034', '00000000-0000-0000-0000-000023780022',
   'Interior Master', 'upcoming', 'Interior', 'Master', null),
  ('00000000-0000-0000-0000-000023780035', '00000000-0000-0000-0000-000023780022',
   'Buried Advanced', 'upcoming', 'Buried', 'Advanced', null),
  ('00000000-0000-0000-0000-000023780036', '00000000-0000-0000-0000-000023780023',
   'Interior Advanced', 'upcoming', 'Interior', 'Advanced', null);
insert into public.classes (id, trial_id, name, status, element, level, section, deleted_at) values
  ('00000000-0000-0000-0000-000023780037', '00000000-0000-0000-0000-000023780022',
   'Interior Advanced', 'upcoming', 'Interior', 'Advanced', null, now());
do $$ begin
  raise notice 'PASS B other section, level, element, trial and a deleted twin are allowed';
end $$;

-- C
do $$
begin
  begin
    update public.classes set section = null, level = 'Advanced'
     where id = '00000000-0000-0000-0000-000023780033';
    raise exception 'FAIL C a class was edited into a duplicate';
  exception when unique_violation then
    raise notice 'PASS C editing a class into a duplicate is refused';
  end;
end $$;

-- D
do $$
begin
  begin
    update public.classes set deleted_at = null
     where id = '00000000-0000-0000-0000-000023780037';
    raise exception 'FAIL D a class was undeleted into a duplicate';
  exception when unique_violation then
    raise notice 'PASS D undeleting into a duplicate is refused';
  end;
end $$;

-- E: build an existing pair with the trigger off, then edit it without touching identity
alter table public.classes disable trigger trg_classes_reject_duplicate_in_trial;
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000023780038', '00000000-0000-0000-0000-000023780022',
   'Interior Advanced', 'upcoming', 'Interior', 'Advanced', null);
alter table public.classes enable trigger trg_classes_reject_duplicate_in_trial;
do $$
begin
  update public.classes set name = 'Interior Advanced (renamed)', entry_fee = 25,
         element = element, level = level, section = section
   where id = '00000000-0000-0000-0000-000023780038';
  raise notice 'PASS E an unrelated update on an existing duplicate is allowed';
end $$;

rollback;
