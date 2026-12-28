-- MYK9-3682, MYK9-3695: the ASCA sport_class_rules match the June 2026 level charts.
-- Level C (section 'C') is judged as its base level, so both rows must match.
-- Fixtures: none; reads the seeded rules.

begin;

do $$
declare
  v_bad text;
  v_rows integer;
begin
  with chart(level, element, areas, hides_fixed, hides_min, hides_max, blank,
             t_fixed, t_min, t_max) as (
    values
      ('Novice',    'Container', 1, 1,    null, null, false, null, 1,    150),
      ('Novice',    'Interior',  1, 1,    null, null, false, null, 1,    150),
      ('Novice',    'Exterior',  1, 1,    null, null, false, null, 1,    150),
      ('Novice',    'Vehicle',   1, 1,    null, null, false, null, 1,    150),
      ('Open',      'Container', 1, null, 1,    2,    false, null, 1,    180),
      ('Open',      'Interior',  1, null, 1,    2,    false, null, 1,    180),
      ('Open',      'Exterior',  1, null, 1,    2,    false, null, 1,    180),
      ('Open',      'Vehicle',   1, null, 1,    2,    false, null, 1,    180),
      ('Advanced',  'Container', 1, null, 1,    3,    false, null, 1,    180),
      ('Advanced',  'Interior',  1, null, 1,    3,    false, null, 1,    300),
      ('Advanced',  'Exterior',  1, null, 1,    3,    false, null, 1,    180),
      ('Advanced',  'Vehicle',   1, null, 1,    3,    false, null, 1,    180),
      ('Excellent', 'Container', 1, null, 0,    4,    true,  null, 1,    240),
      ('Excellent', 'Interior',  1, null, 0,    4,    true,  null, 1,    360),
      ('Excellent', 'Exterior',  1, null, 0,    4,    true,  null, 1,    240),
      ('Excellent', 'Vehicle',   1, null, 0,    4,    true,  null, 1,    240)
  ),
  seeded as (
    select r.*
      from public.sport_class_rules r
      join public.sport_templates st on st.id = r.sport_template_id
     where st.sport_code = 'asca-scent-detection'
  )
  select string_agg(s.class_name, ', ' order by s.display_order) filter (where
           c.level is null
           or (s.area_count, s.hide_count_fixed, s.hide_count_min, s.hide_count_max, s.has_blank,
               s.max_time_seconds_fixed, s.max_time_seconds_min, s.max_time_seconds_max,
               s.max_time_seconds_area2, s.max_time_seconds_area3)
              is distinct from
              (c.areas, c.hides_fixed::integer, c.hides_min::integer, c.hides_max::integer, c.blank,
               c.t_fixed::integer, c.t_min::integer, c.t_max::integer,
               null::integer, null::integer)),
         count(*)
    into v_bad, v_rows
    from seeded s
    left join chart c on c.level = s.level and c.element = s.element;

  if v_rows <> 32 then
    raise exception 'FAIL A expected 32 ASCA rules (16 classes x sections base and C), found %', v_rows;
  end if;
  if v_bad is not null then
    raise exception 'FAIL A ASCA rules differ from the June 2026 charts: %', v_bad;
  end if;
  raise notice 'PASS A all 32 ASCA rules match the June 2026 charts';
end $$;

rollback;
