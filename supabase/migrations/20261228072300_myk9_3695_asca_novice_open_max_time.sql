-- =============================================================================
-- ASCA Novice and Open: the judge sets the time, up to the maximum (MYK9-3695)
-- =============================================================================
-- ASCA Scent Detection rules 5.4.5 (Novice) and 6.4.6 (Open), June 2026: "Actual
-- search time to be determined by the judge with a maximum time of" 2:30 and
-- 3:00. They were stored as fixed times, so a judge who set less could not record
-- it. Now stored like Advanced and Excellent (MYK9-3682): min = 1, max = the
-- rule's maximum.
--
-- Classes not yet started were given the maximum automatically when they were made.
-- That time is cleared so the judge is asked. A shorter saved time was chosen by
-- someone and stays.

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
     SET max_time_seconds_fixed = NULL,
         max_time_seconds_min = 1,
         max_time_seconds_max = CASE level WHEN 'Novice' THEN 150 ELSE 180 END,
         updated_at = now()
   WHERE sport_template_id = v_template_id
     AND level IN ('Novice', 'Open');
  GET DIAGNOSTICS v_rules = ROW_COUNT;

  -- 4 elements x 2 levels x sections (base, C).
  IF v_rules <> 16 THEN
    RAISE EXCEPTION 'Expected 16 ASCA Novice/Open rules, updated %', v_rules;
  END IF;

  -- Only classes not yet started: one in progress may be scored on paper or on a
  -- device still offline, and keeps the time it started with.
  -- Each is touched, cleared or not: a device keeps the class's rule with the
  -- class and reads the new one only when the class row changes.
  UPDATE public.classes c
     SET time_limit_seconds =
           CASE WHEN c.time_limit_seconds >= CASE c.level WHEN 'Novice' THEN 150 ELSE 180 END
                THEN NULL ELSE c.time_limit_seconds END,
         updated_at = now()
    FROM public.trials tr
   WHERE tr.id = c.trial_id
     AND tr.registry_id = 'ASCA'
     AND c.level IN ('Novice', 'Open')
     AND c.deleted_at IS NULL
     AND COALESCE(c.status, 'upcoming') IN ('upcoming', 'setup')
     AND NOT EXISTS (SELECT 1 FROM public.entries e
                      WHERE e.class_id = c.id AND e.deleted_at IS NULL AND e.is_scored);
  GET DIAGNOSTICS v_classes = ROW_COUNT;

  RAISE NOTICE 'MYK9-3695: % ASCA rules corrected, % unstarted classes updated', v_rules, v_classes;
END;
$$;
