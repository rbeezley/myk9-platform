-- MYK9-3755: a new class is never stored without its rulebook settings.
-- Behavioural contract for 20261229234500_myk9_3755_fill_class_rule_fields.sql.
--
--   1. A class sent with the fields empty takes them from its rule.
--   2. A level with no sections and a blank level both find the Detective rule.
--   3. Values the writer sent are kept.
--   4. A class with no rule is left as sent.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

BEGIN;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES ('00000000-0000-0000-0000-000037550001', 'MYK9-3755 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = '00000000-0000-0000-0000-000037550001';

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000037550002', 'MYK9-3755 Show', 'AKC', current_date + 30,
        current_date + 30, '00000000-0000-0000-0000-000037550001', 'draft');

INSERT INTO public.trials (id, show_id, name, date, trial_type, registry_id)
VALUES ('00000000-0000-0000-0000-000037550003', '00000000-0000-0000-0000-000037550002',
        'Trial 1', current_date + 30, 'scent_work', 'AKC');

INSERT INTO public.classes (id, trial_id, name, element, level, section, timer_mode, hides_known,
                            distraction_count, num_areas, num_hides, time_limit_seconds)
VALUES
  ('00000000-0000-0000-0000-000037550011', '00000000-0000-0000-0000-000037550003',
   'Interior Excellent', 'Interior', 'Excellent', NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-000037550012', '00000000-0000-0000-0000-000037550003',
   'Detective', 'Detective', '', NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  ('00000000-0000-0000-0000-000037550013', '00000000-0000-0000-0000-000037550003',
   'Container Novice A', 'Container', 'Novice', 'A', 'dual', false, 7, 9, 8, 77),
  ('00000000-0000-0000-0000-000037550014', '00000000-0000-0000-0000-000037550003',
   'Not A Class', 'Not A Class', 'Novice', NULL, NULL, NULL, NULL, NULL, NULL, NULL);

DO $$
DECLARE
  v_mismatched text;
BEGIN
  -- 1 and 2: every field equals the rule's (NULL where the rule is a band).
  SELECT string_agg(c.name, ', ') INTO v_mismatched
    FROM public.classes c
    JOIN public.sport_templates st ON st.organization = 'AKC'
    JOIN public.sport_class_rules r
      ON r.sport_template_id = st.id
     AND r.element = c.element
     AND r.level IS NOT DISTINCT FROM NULLIF(c.level, '')
   WHERE c.id IN ('00000000-0000-0000-0000-000037550011', '00000000-0000-0000-0000-000037550012')
     AND (c.timer_mode, c.hides_known, c.distraction_count, c.num_areas, c.num_hides,
          c.time_limit_seconds)
         IS NOT DISTINCT FROM
         (r.timer_mode, r.hides_known, r.distraction_count_min, r.area_count, r.hide_count_fixed,
          r.max_time_seconds_fixed);
  IF v_mismatched IS NULL OR v_mismatched NOT LIKE '%Interior Excellent%'
     OR v_mismatched NOT LIKE '%Detective%' THEN
    RAISE EXCEPTION 'FILL matched only: %', coalesce(v_mismatched, '(none)');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.classes
     WHERE id = '00000000-0000-0000-0000-000037550011' AND num_areas > 1
  ) THEN
    RAISE EXCEPTION 'FILL Interior Excellent has no second search area';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.classes
     WHERE id = '00000000-0000-0000-0000-000037550013'
       AND (timer_mode, hides_known, distraction_count, num_areas, num_hides, time_limit_seconds)
           = ('dual', false, 7, 9, 8, 77)
  ) THEN
    RAISE EXCEPTION 'KEEP a sent value was replaced';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.classes
     WHERE id = '00000000-0000-0000-0000-000037550014'
       AND timer_mode IS NULL AND num_areas IS NULL
  ) THEN
    RAISE EXCEPTION 'NO RULE the class was changed';
  END IF;
END;
$$;

ROLLBACK;
