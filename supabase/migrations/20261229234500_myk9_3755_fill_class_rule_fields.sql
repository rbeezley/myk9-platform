-- =============================================================================
-- A new class never lands without its rulebook settings (MYK9-3755)
-- =============================================================================
-- The app copies timer mode, hides known, distractions, search areas, hides and a
-- fixed max time from sport_class_rules when it creates a class, and now refuses
-- to save without them. This is the server's backstop for a writer that sends
-- them empty anyway (an older app build, a queued offline save).
--
-- It FILLS rather than refuses: a refusal would strand a queued offline class.
-- Only NULLs are filled, only on INSERT: a value the writer sent is kept, and a
-- column left out of the INSERT keeps its column default. A banded hide count and
-- a banded max time stay NULL (the judge sets them). No rule, no change.
--
-- No backfill: on 2026-12-29 no live class was missing one of these values.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.fill_class_rule_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rule public.sport_class_rules%ROWTYPE;
BEGIN
  SELECT r.* INTO v_rule
    FROM public.trials t
    JOIN public.sport_templates st ON st.organization = t.registry_id
    JOIN public.sport_class_rules r ON r.sport_template_id = st.id
   WHERE t.id = NEW.trial_id
     AND r.element = NEW.element
     AND r.level IS NOT DISTINCT FROM NULLIF(NEW.level, '')
   ORDER BY (r.section IS NOT DISTINCT FROM NULLIF(NEW.section, '')) DESC, r.display_order
   LIMIT 1;

  IF FOUND THEN
    NEW.timer_mode := COALESCE(NEW.timer_mode, v_rule.timer_mode);
    NEW.hides_known := COALESCE(NEW.hides_known, v_rule.hides_known);
    NEW.distraction_count := COALESCE(NEW.distraction_count, v_rule.distraction_count_min);
    NEW.num_areas := COALESCE(NEW.num_areas, v_rule.area_count);
    NEW.num_hides := COALESCE(NEW.num_hides, v_rule.hide_count_fixed);
    NEW.time_limit_seconds := COALESCE(NEW.time_limit_seconds, v_rule.max_time_seconds_fixed);
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.fill_class_rule_fields()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS classes_fill_rule_fields ON public.classes;
CREATE TRIGGER classes_fill_rule_fields
  BEFORE INSERT ON public.classes
  FOR EACH ROW
  EXECUTE FUNCTION private.fill_class_rule_fields();

COMMIT;
