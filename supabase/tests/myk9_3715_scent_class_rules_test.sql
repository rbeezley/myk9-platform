-- MYK9-3715: the AKC and UKC sport_class_rules match their rulebooks.
-- Fixtures: none; reads the seeded rules.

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

rollback;
