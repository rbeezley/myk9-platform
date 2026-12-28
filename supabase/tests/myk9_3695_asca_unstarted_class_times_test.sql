-- MYK9-3695: the data fix clears the automatic Novice/Open maximum only on classes
-- not yet started, and keeps a shorter time someone chose. Re-runs the migration
-- over fixtures; everything rolls back.

begin;

insert into public.clubs (id, name) values
  ('00000000-0000-0000-0000-000003695020', 'MYK9-3695 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000003695021', 'MYK9-3695 Show', 'ASCA', current_date, current_date,
   '00000000-0000-0000-0000-000003695020', 'published');
insert into public.trials (id, show_id, name, date, registry_id) values
  ('00000000-0000-0000-0000-000003695022', '00000000-0000-0000-0000-000003695021',
   'MYK9-3695 Trial', current_date, 'ASCA');
insert into public.classes
    (id, trial_id, name, status, element, level, section, time_limit_seconds) values
  ('00000000-0000-0000-0000-000003695031', '00000000-0000-0000-0000-000003695022',
   'Container Novice', 'upcoming', 'Container', 'Novice', 'A', 150),
  ('00000000-0000-0000-0000-000003695032', '00000000-0000-0000-0000-000003695022',
   'Container Open', 'upcoming', 'Container', 'Open', 'A', 180),
  ('00000000-0000-0000-0000-000003695033', '00000000-0000-0000-0000-000003695022',
   'Interior Novice', 'upcoming', 'Interior', 'Novice', 'A', 120),
  ('00000000-0000-0000-0000-000003695034', '00000000-0000-0000-0000-000003695022',
   'Exterior Novice', 'in_progress', 'Exterior', 'Novice', 'A', 150),
  ('00000000-0000-0000-0000-000003695035', '00000000-0000-0000-0000-000003695022',
   'Vehicle Open', 'completed', 'Vehicle', 'Open', 'A', 180);

\ir ../migrations/20261228072300_myk9_3695_asca_novice_open_max_time.sql

do $$
declare
  v_bad text;
begin
  select string_agg(c.name || ' = ' || coalesce(c.time_limit_seconds::text, 'null'), ', ')
    into v_bad
    from (values
        ('00000000-0000-0000-0000-000003695031'::uuid, null::integer),
        ('00000000-0000-0000-0000-000003695032'::uuid, null),
        ('00000000-0000-0000-0000-000003695033'::uuid, 120),
        ('00000000-0000-0000-0000-000003695034'::uuid, 150),
        ('00000000-0000-0000-0000-000003695035'::uuid, 180)
      ) as want(id, seconds)
    join public.classes c on c.id = want.id
   where c.time_limit_seconds is distinct from want.seconds;

  if v_bad is not null then
    raise exception 'FAIL A wrong class times after the MYK9-3695 data fix: %', v_bad;
  end if;
  raise notice 'PASS A only unstarted classes on the automatic maximum were cleared';
end $$;

rollback;
