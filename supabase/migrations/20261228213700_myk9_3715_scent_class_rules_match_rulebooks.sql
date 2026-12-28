-- =============================================================================
-- AKC and UKC scent class rules match their rulebooks (MYK9-3715)
-- =============================================================================
-- Sources: Regulations for AKC Scent Work, Amended August 2025, Ch. 7 and 8
-- (docs/rulebooks/akc-scent-work-regulations.txt); UKC Official Nosework Rulebook,
-- Ch. 3 and 6 to 10 (docs/rulebooks/ukc-nose-work-rules.txt).
--
-- AKC
--   Odors (7 §2): Novice Birch; Advanced +Anise; Excellent +Clove; Master +Cypress.
--     Handler Discrimination searches for the handler's scent, not an oil (8 §1).
--     Detective already lists all four (9 §6).
--   Exterior Master: 1 to 4 hides (7 §6).
--   Handler Discrimination Advanced: no distractions (8 §12).
--   Interior Master: one area may be blank (7 §5).
--
-- UKC (element classes)    Superior        Master                 Elite
--   Required odor          Clove           Myrrh                  Vetiver
--   Also allowed           Birch, Anise    Birch, Anise, Clove    Birch, Anise, Clove, Myrrh
--   Hides                  2, announced    3, announced           1 to 4, not announced
--   Distractions: Novice 0, Advanced 1, Superior 1, Master 1, Elite 2.
--   Interior Superior, Master and Elite may have a blank area.

DO $$
DECLARE
  v_akc uuid;
  v_ukc uuid;
  v_rows integer;
  v_classes integer;
BEGIN
  SELECT id INTO v_akc FROM public.sport_templates WHERE sport_code = 'akc-scent-work';
  SELECT id INTO v_ukc FROM public.sport_templates WHERE sport_code = 'ukc-nosework';
  IF v_akc IS NULL OR v_ukc IS NULL THEN
    RAISE EXCEPTION 'akc-scent-work or ukc-nosework sport template not found';
  END IF;

  UPDATE public.sport_class_rules
     SET odors = CASE
           WHEN element = 'Handler Discrimination' THEN ARRAY[]::text[]
           WHEN level = 'Novice' THEN ARRAY['Birch']
           WHEN level = 'Advanced' THEN ARRAY['Birch', 'Anise']
           WHEN level = 'Excellent' THEN ARRAY['Birch', 'Anise', 'Clove']
           ELSE ARRAY['Birch', 'Anise', 'Clove', 'Cypress']
         END,
         updated_at = now()
   WHERE sport_template_id = v_akc
     AND element <> 'Detective';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  -- 5 elements x (Novice A, Novice B, Advanced, Excellent, Master).
  IF v_rows <> 25 THEN
    RAISE EXCEPTION 'Expected 25 AKC odor rules, updated %', v_rows;
  END IF;

  UPDATE public.sport_class_rules
     SET hide_count_max = 4, updated_at = now()
   WHERE sport_template_id = v_akc AND element = 'Exterior' AND level = 'Master';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Expected 1 AKC Exterior Master rule, updated %', v_rows;
  END IF;

  UPDATE public.sport_class_rules
     SET distraction_count_min = 0, distraction_count_max = 0, updated_at = now()
   WHERE sport_template_id = v_akc
     AND element = 'Handler Discrimination' AND level = 'Advanced';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Expected 1 AKC HD Advanced rule, updated %', v_rows;
  END IF;

  UPDATE public.sport_class_rules
     SET has_blank = true, updated_at = now()
   WHERE sport_template_id = v_akc AND element = 'Interior' AND level = 'Master';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Expected 1 AKC Interior Master rule, updated %', v_rows;
  END IF;

  UPDATE public.sport_class_rules
     SET odors = CASE level
           WHEN 'Superior' THEN ARRAY['Clove', 'Birch', 'Anise']
           WHEN 'Master' THEN ARRAY['Myrrh', 'Birch', 'Anise', 'Clove']
           WHEN 'Elite' THEN ARRAY['Vetiver', 'Birch', 'Anise', 'Clove', 'Myrrh']
           ELSE odors
         END,
         hide_count_fixed = CASE level WHEN 'Superior' THEN 2
                                       WHEN 'Master' THEN 3
                                       ELSE hide_count_fixed END,
         hide_count_min = CASE WHEN level IN ('Superior', 'Master') THEN NULL
                               WHEN level = 'Elite' THEN 1
                               ELSE hide_count_min END,
         hide_count_max = CASE WHEN level IN ('Superior', 'Master') THEN NULL
                               WHEN level = 'Elite' THEN 4
                               ELSE hide_count_max END,
         hides_known = (level <> 'Elite'),
         distraction_count_min = CASE level WHEN 'Novice' THEN 0 WHEN 'Elite' THEN 2 ELSE 1 END,
         distraction_count_max = CASE level WHEN 'Novice' THEN 0 WHEN 'Elite' THEN 2 ELSE 1 END,
         has_blank = (element = 'Interior' AND level IN ('Superior', 'Master', 'Elite')),
         updated_at = now()
   WHERE sport_template_id = v_ukc
     AND element <> 'Handler Discrimination';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  -- 4 elements x 5 levels x sections A and B.
  IF v_rows <> 40 THEN
    RAISE EXCEPTION 'Expected 40 UKC element rules, updated %', v_rows;
  END IF;

  -- Classes copied their hide and distraction counts from the old rows. Only a
  -- value still equal to the old default is corrected; one a person set stays.
  -- Only classes not yet started: status alone lags until the first score syncs,
  -- so a dog already in the ring counts as started. Every unstarted class whose
  -- rule changed is touched, so devices refresh their cached rule.
  UPDATE public.classes c
     -- UKC Superior and Master never had a fixed count before, so any value is
     -- the judge's own.
     SET num_hides = CASE
           WHEN tr.registry_id = 'UKC' AND c.num_hides IS NULL AND c.level = 'Superior' THEN 2
           WHEN tr.registry_id = 'UKC' AND c.num_hides IS NULL AND c.level = 'Master' THEN 3
           ELSE c.num_hides
         END,
         -- Announcing a judge's own different count would leak it, so it stays blind.
         hides_known = CASE
           WHEN tr.registry_id = 'UKC' AND c.level = 'Superior'
                AND COALESCE(c.num_hides, 2) = 2 THEN true
           WHEN tr.registry_id = 'UKC' AND c.level = 'Master'
                AND COALESCE(c.num_hides, 3) = 3 THEN true
           ELSE c.hides_known
         END,
         distraction_count = CASE
           WHEN tr.registry_id = 'UKC' AND c.level <> 'Novice'
                AND COALESCE(c.distraction_count, 0) = 0
             THEN CASE c.level WHEN 'Elite' THEN 2 ELSE 1 END
           WHEN tr.registry_id = 'AKC' AND c.element = 'Handler Discrimination'
                AND c.level = 'Advanced' AND c.distraction_count = 1 THEN 0
           ELSE c.distraction_count
         END,
         updated_at = now()
    FROM public.trials tr
   WHERE tr.id = c.trial_id
     AND ((tr.registry_id = 'AKC'
           AND c.element IN ('Container', 'Interior', 'Exterior', 'Buried',
                             'Handler Discrimination'))
          OR (tr.registry_id = 'UKC'
              AND c.element IN ('Container', 'Interior', 'Exterior', 'Vehicle')
              AND c.level IN ('Advanced', 'Superior', 'Master', 'Elite')))
     AND c.deleted_at IS NULL
     AND COALESCE(c.status, 'upcoming') IN ('upcoming', 'setup')
     AND NOT EXISTS (SELECT 1 FROM public.entries e
                      WHERE e.class_id = c.id AND e.deleted_at IS NULL
                        AND (e.is_in_ring IS TRUE OR e.is_scored IS TRUE));
  GET DIAGNOSTICS v_classes = ROW_COUNT;

  RAISE NOTICE 'MYK9-3715: AKC and UKC rules corrected, % unstarted classes refreshed', v_classes;
END;
$$;
