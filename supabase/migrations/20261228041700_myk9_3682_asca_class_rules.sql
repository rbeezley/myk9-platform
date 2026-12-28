-- =============================================================================
-- ASCA Scent Detection class rules match the June 2026 charts (MYK9-3682)
-- =============================================================================
-- Source: ASCA Scent Detection Program Rules, June 2026, chapters 5 to 8
-- (https://asca.org/wp-content/uploads/2023/07/scentdetrules.pdf). Level C is
-- judged the same as its base level (5.2.2, 6.2.2, 7.2.2, 8.2.2).
--
--   Level      Areas  Hides   Max time (Container/Exterior/Vehicle | Interior)
--   Novice     1      1       2:30 fixed | 2:30 fixed          (unchanged)
--   Open       1      1-2     3:00 fixed | 3:00 fixed          (areas only)
--   Advanced   1      1-3     up to 3:00 | up to 5:00
--   Excellent  1      0-4     up to 4:00 | up to 6:00
--
-- "Up to" is stored as min = 1, max = the rule's maximum: the judge chooses the
-- time and there is no floor. ringside_update_class and the Set Max Time dialog
-- only apply a ceiling when both min and max are set.
--
-- Interior Advanced and Excellent may be split into 2 areas; that is the judge's
-- choice at ringside (MYK9-1625), so they still start at 1.

DO $$
DECLARE
  v_template_id uuid;
  v_rules integer;
  v_classes integer;
BEGIN
  SELECT id INTO v_template_id
    FROM public.sport_templates
   WHERE sport_code = 'asca-scent-detection';

  IF v_template_id IS NULL THEN
    RAISE EXCEPTION 'asca-scent-detection sport template not found';
  END IF;

  UPDATE public.sport_class_rules
     SET area_count = 1,
         hide_count_min = CASE level WHEN 'Advanced' THEN 1
                                     WHEN 'Excellent' THEN 0
                                     ELSE hide_count_min END,
         hide_count_max = CASE level WHEN 'Advanced' THEN 3
                                     WHEN 'Excellent' THEN 4
                                     ELSE hide_count_max END,
         has_blank = (level = 'Excellent'),
         max_time_seconds_min = CASE WHEN level IN ('Advanced', 'Excellent') THEN 1
                                     ELSE max_time_seconds_min END,
         max_time_seconds_max = CASE
           WHEN level = 'Advanced' THEN CASE WHEN element = 'Interior' THEN 300 ELSE 180 END
           WHEN level = 'Excellent' THEN CASE WHEN element = 'Interior' THEN 360 ELSE 240 END
           ELSE max_time_seconds_max END,
         updated_at = now()
   WHERE sport_template_id = v_template_id
     AND level IN ('Open', 'Advanced', 'Excellent');
  GET DIAGNOSTICS v_rules = ROW_COUNT;

  -- 4 elements x 3 levels x sections (base, C).
  IF v_rules <> 24 THEN
    RAISE EXCEPTION 'Expected 24 ASCA Open/Advanced/Excellent rules, updated %', v_rules;
  END IF;

  -- Classes already created from the old rows. Only ones not yet run: a class
  -- with a result keeps what it was judged under. Interior is left alone (2 areas
  -- is the judge's legal choice, and MYK9-1631 already fixed its starting count).
  -- A max time over the new ceiling is cleared so the judge is asked again.
  UPDATE public.classes c
     SET num_areas = CASE WHEN c.element = 'Interior' THEN c.num_areas ELSE 1 END,
         time_limit_area2_seconds =
           CASE WHEN c.element <> 'Interior' OR c.time_limit_area2_seconds > rule.ceiling
                THEN NULL ELSE c.time_limit_area2_seconds END,
         time_limit_area3_seconds = NULL,
         time_limit_seconds =
           CASE WHEN c.time_limit_seconds > rule.ceiling THEN NULL
                ELSE c.time_limit_seconds END
    FROM public.trials tr,
         (SELECT DISTINCT element, level,
                 COALESCE(max_time_seconds_fixed, max_time_seconds_max) AS ceiling
            FROM public.sport_class_rules
           WHERE sport_template_id = v_template_id) AS rule
   WHERE tr.id = c.trial_id
     AND tr.registry_id = 'ASCA'
     AND c.deleted_at IS NULL
     AND c.status IS DISTINCT FROM 'completed'
     AND NOT EXISTS (SELECT 1 FROM public.entries e
                      WHERE e.class_id = c.id AND e.deleted_at IS NULL AND e.is_scored)
     AND rule.element = c.element
     AND rule.level = c.level
     AND c.level IN ('Open', 'Advanced', 'Excellent')
     AND ((c.element <> 'Interior' AND (c.num_areas > 1
                                        OR c.time_limit_area2_seconds IS NOT NULL))
          OR c.time_limit_area3_seconds IS NOT NULL
          OR c.time_limit_area2_seconds > rule.ceiling
          OR c.time_limit_seconds > rule.ceiling);
  GET DIAGNOSTICS v_classes = ROW_COUNT;

  RAISE NOTICE 'MYK9-3682: % ASCA rules corrected, % classes corrected', v_rules, v_classes;
END;
$$;
