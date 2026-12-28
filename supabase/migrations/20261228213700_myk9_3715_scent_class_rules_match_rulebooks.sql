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

  -- Classes copied their hide and distraction counts from the old rows. Only ones
  -- not yet run are corrected: a class with a result keeps what it was judged under.
  -- UKC Elite's count stays the judge's own.
  UPDATE public.classes c
     SET num_hides = COALESCE(rule.hide_count_fixed, c.num_hides),
         hides_known = rule.hides_known,
         distraction_count = rule.distraction_count_min,
         updated_at = now()
    FROM public.trials tr,
         (SELECT DISTINCT sport_template_id, element, level, hide_count_fixed,
                          hides_known, distraction_count_min
            FROM public.sport_class_rules
           WHERE (sport_template_id = v_ukc AND element <> 'Handler Discrimination')
              OR (sport_template_id = v_akc
                  AND element = 'Handler Discrimination' AND level = 'Advanced')) AS rule
   WHERE tr.id = c.trial_id
     AND tr.registry_id = CASE rule.sport_template_id WHEN v_ukc THEN 'UKC' ELSE 'AKC' END
     AND c.element = rule.element
     AND c.level = rule.level
     AND c.deleted_at IS NULL
     AND c.status IS DISTINCT FROM 'completed'
     AND NOT EXISTS (SELECT 1 FROM public.entries e
                      WHERE e.class_id = c.id AND e.deleted_at IS NULL AND e.is_scored)
     AND (c.distraction_count IS DISTINCT FROM rule.distraction_count_min
          OR c.hides_known IS DISTINCT FROM rule.hides_known
          OR c.num_hides IS DISTINCT FROM COALESCE(rule.hide_count_fixed, c.num_hides));
  GET DIAGNOSTICS v_classes = ROW_COUNT;

  RAISE NOTICE 'MYK9-3715: AKC and UKC rules corrected, % classes corrected', v_classes;
END;
$$;
