-- MYK9-3715: the AKC and UKC sport_class_rules match their rulebooks.
-- A and B read the seeded rules. C re-runs the migration over fixture classes:
-- it corrects only old defaults, only on classes not yet started. All rolls back.

begin;

do $$
declare
  v_bad text;
  v_rows integer;
begin
  select string_agg(r.class_name, ', ' order by r.display_order) filter (where
           r.odors is distinct from case
             when r.element = 'Handler Discrimination' then array[]::text[]
             when r.level = 'Novice' then array['Birch']
             when r.level = 'Advanced' then array['Birch', 'Anise']
             when r.level = 'Excellent' then array['Birch', 'Anise', 'Clove']
             else array['Birch', 'Anise', 'Clove', 'Cypress']
           end
           or (r.element = 'Exterior' and r.level = 'Master'
               and (r.hide_count_min, r.hide_count_max) is distinct from (1, 4))
           or (r.element = 'Handler Discrimination' and r.level = 'Advanced'
               and r.distraction_count_max <> 0)
           or (r.element = 'Interior' and r.level = 'Master' and not r.has_blank)),
         count(*)
    into v_bad, v_rows
    from public.sport_class_rules r
    join public.sport_templates st on st.id = r.sport_template_id
   where st.sport_code = 'akc-scent-work';

  if v_rows <> 26 then
    raise exception 'FAIL A expected 26 AKC rules, found %', v_rows;
  end if;
  if v_bad is not null then
    raise exception 'FAIL A AKC rules differ from the rulebook: %', v_bad;
  end if;
  raise notice 'PASS A AKC rules match the rulebook';

  with chart(level, odors, hides_fixed, hides_min, hides_max, known, distractions) as (
    values
      ('Novice',   array['Birch'], 1,    null, null, true,  0),
      ('Advanced', array['Anise'], 1,    null, null, true,  1),
      ('Superior', array['Clove', 'Birch', 'Anise'], 2, null, null, true, 1),
      ('Master',   array['Myrrh', 'Birch', 'Anise', 'Clove'], 3, null, null, true, 1),
      ('Elite',    array['Vetiver', 'Birch', 'Anise', 'Clove', 'Myrrh'], null, 1, 4, false, 2)
  )
  select string_agg(r.class_name, ', ' order by r.display_order) filter (where
           c.level is null
           or (r.odors, r.hide_count_fixed, r.hide_count_min, r.hide_count_max, r.hides_known,
               r.distraction_count_min, r.distraction_count_max, r.has_blank)
              is distinct from
              (c.odors, c.hides_fixed::integer, c.hides_min::integer, c.hides_max::integer,
               c.known, c.distractions, c.distractions,
               r.element = 'Interior' and r.level in ('Superior', 'Master', 'Elite'))),
         count(*)
    into v_bad, v_rows
    from public.sport_class_rules r
    join public.sport_templates st on st.id = r.sport_template_id
    left join chart c on c.level = r.level
   where st.sport_code = 'ukc-nosework'
     and r.element <> 'Handler Discrimination';

  if v_rows <> 40 then
    raise exception 'FAIL B expected 40 UKC element rules, found %', v_rows;
  end if;
  if v_bad is not null then
    raise exception 'FAIL B UKC rules differ from the rulebook: %', v_bad;
  end if;
  raise notice 'PASS B UKC element rules match the rulebook';
end $$;

insert into public.clubs (id, name) values
  ('00000000-0000-0000-0000-000003715020', 'MYK9-3715 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000003715021', 'MYK9-3715 UKC Show', 'UKC', current_date, current_date,
   '00000000-0000-0000-0000-000003715020', 'published'),
  ('00000000-0000-0000-0000-000003715024', 'MYK9-3715 AKC Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000003715020', 'published');
insert into public.trials (id, show_id, name, date, registry_id) values
  ('00000000-0000-0000-0000-000003715022', '00000000-0000-0000-0000-000003715024', 'MYK9-3715 AKC', current_date, 'AKC'),
  ('00000000-0000-0000-0000-000003715023', '00000000-0000-0000-0000-000003715021', 'MYK9-3715 UKC', current_date, 'UKC');
insert into public.classes
    (id, trial_id, name, status, element, level, section,
     num_hides, hides_known, distraction_count, updated_at) values
  ('00000000-0000-0000-0000-000003715031', '00000000-0000-0000-0000-000003715023',
   'Vehicle Advanced', 'upcoming', 'Vehicle', 'Advanced', 'A', 2, true, 0, '2000-01-01'),
  ('00000000-0000-0000-0000-000003715032', '00000000-0000-0000-0000-000003715023',
   'Container Superior', 'upcoming', 'Container', 'Superior', 'A', null, false, 0, '2000-01-01'),
  ('00000000-0000-0000-0000-000003715033', '00000000-0000-0000-0000-000003715023',
   'Exterior Master', 'upcoming', 'Exterior', 'Master', 'A', 4, false, 2, '2000-01-01'),
  ('00000000-0000-0000-0000-000003715034', '00000000-0000-0000-0000-000003715023',
   'Interior Elite', 'in_progress', 'Interior', 'Elite', 'A', null, false, 0, '2000-01-01'),
  ('00000000-0000-0000-0000-000003715035', '00000000-0000-0000-0000-000003715023',
   'Interior Master', 'upcoming', 'Interior', 'Master', 'A', null, false, 0, '2000-01-01'),
  ('00000000-0000-0000-0000-000003715036', '00000000-0000-0000-0000-000003715022',
   'Handler Discrimination Advanced', 'upcoming', 'Handler Discrimination', 'Advanced', null, 2, true, 1, '2000-01-01'),
  ('00000000-0000-0000-0000-000003715037', '00000000-0000-0000-0000-000003715022',
   'Exterior Master', 'upcoming', 'Exterior', 'Master', 'A', 2, false, 3, '2000-01-01');
-- A dog in the ring before any score: the status still reads 'upcoming'.
insert into public.entries (class_id, show_id, trial_id, entry_status, is_in_ring) values
  ('00000000-0000-0000-0000-000003715035', '00000000-0000-0000-0000-000003715021', '00000000-0000-0000-0000-000003715023', 'confirmed', true);

\ir ../migrations/20261228213700_myk9_3715_scent_class_rules_match_rulebooks.sql

do $$
declare
  v_bad text;
begin
  select string_agg(c.name || ' = ' || row(c.num_hides, c.hides_known, c.distraction_count,
                                           c.updated_at > '2001-01-01')::text, ', ')
    into v_bad
    from (values
        ('00000000-0000-0000-0000-000003715031'::uuid, 2,          true,  1, true),
        ('00000000-0000-0000-0000-000003715032'::uuid, 2,          true,  1, true),
        ('00000000-0000-0000-0000-000003715033'::uuid, 4,          false, 2, true),
        ('00000000-0000-0000-0000-000003715034'::uuid, null,       false, 0, false),
        ('00000000-0000-0000-0000-000003715035'::uuid, null,       false, 0, false),
        ('00000000-0000-0000-0000-000003715036'::uuid, 2,          true,  0, true),
        ('00000000-0000-0000-0000-000003715037'::uuid, 2,          false, 3, true)
      ) as want(id, hides, known, distractions, touched)
    join public.classes c on c.id = want.id
   where (c.num_hides, c.hides_known, c.distraction_count, c.updated_at > '2001-01-01')
         is distinct from (want.hides, want.known, want.distractions, want.touched);

  if v_bad is not null then
    raise exception 'FAIL C wrong classes after the MYK9-3715 data fix: %', v_bad;
  end if;
  raise notice 'PASS C only old defaults on unstarted classes were corrected';
end $$;

rollback;
