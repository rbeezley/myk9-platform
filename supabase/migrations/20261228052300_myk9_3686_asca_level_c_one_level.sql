-- MYK9-3686: an ASCA dog may not hold a Level C class and a class of another level in one trial.
--
-- ASCA Scent Detection rules (June 2026) §5.2.6, §6.2.6, §7.2.6, §8.2.4: "Dogs may not compete in
-- Novice Level C element class and any other element class (different level) in one trial." A base
-- class and a Level C class of the SAME level are allowed, and so are two levels with no Level C.
--
-- The entry wizard says so before anyone picks the class; these triggers are the rule every other
-- path meets. What a dog "holds" in a trial: a live entry, a waiting or offered wait-list row, and a
-- random-draw request. Each of the three is checked against all of them when it is created, so no
-- conflicting pair can be left for a wait-list offer or the draw to trip over. A payable cart line is
-- checked against the same three and against the other lines of its cart, so no card is charged for
-- a line that would be refused.
--
-- Deploy order: push before or with the front end. Nothing existing is rewritten or re-checked.
-- Behavioral test: supabase/tests/myk9_3686_asca_level_c_one_level_test.sql.
-- Rollback: drop the six triggers below, then private.refuse_asca_level_c() and
--           private.asca_level_c_conflict(uuid, uuid, uuid, uuid).

BEGIN;

SET LOCAL lock_timeout = '5s';

-- The name of a class the dog holds in p_class_id's trial that p_class_id may not join, or NULL.
CREATE FUNCTION private.asca_level_c_conflict(
  p_dog_id uuid,
  p_class_id uuid,
  p_exclude_entry_id uuid DEFAULT NULL,
  p_cart_id uuid DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_trial_id uuid;
  v_level text;
  v_level_c boolean;
  v_other text;
BEGIN
  SELECT c.trial_id, lower(c.level), upper(coalesce(c.section, '')) = 'C'
  INTO v_trial_id, v_level, v_level_c
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = p_class_id
    AND t.registry_id = 'ASCA';

  IF NOT FOUND OR p_dog_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Two writers for the same dog and trial take turns, so neither misses the other's row.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('ascalevelc:' || p_dog_id::text || ':' || v_trial_id::text)
  );

  -- The dog already holds this very class (paying for it, or a restore): the rule was met then.
  IF EXISTS (
    SELECT 1 FROM public.entries e
    WHERE e.dog_id = p_dog_id AND e.class_id = p_class_id AND e.deleted_at IS NULL
      AND e.id IS DISTINCT FROM p_exclude_entry_id
      AND coalesce(e.entry_status, '') <> ALL (ARRAY['withdrawn', 'scratched', 'cancelled', 'moved'])
  ) THEN
    RETURN NULL;
  END IF;

  SELECT concat_ws(' ', c.element, c.level, nullif(c.section, ''))
  INTO v_other
  FROM public.classes c
  WHERE c.trial_id = v_trial_id
    AND c.id <> p_class_id
    AND lower(c.level) IS DISTINCT FROM v_level
    AND (v_level_c OR upper(coalesce(c.section, '')) = 'C')
    AND (
      EXISTS (
        SELECT 1 FROM public.entries e
        WHERE e.class_id = c.id AND e.dog_id = p_dog_id AND e.deleted_at IS NULL
          AND e.id IS DISTINCT FROM p_exclude_entry_id
          AND coalesce(e.entry_status, '') <> ALL (ARRAY['withdrawn', 'scratched', 'cancelled', 'moved'])
      )
      OR EXISTS (
        SELECT 1 FROM public.waitlist_entries w
        WHERE w.class_id = c.id AND w.dog_id = p_dog_id AND w.status IN ('waiting', 'offered')
      )
      OR EXISTS (
        SELECT 1 FROM public.entry_draw_requests r
        WHERE r.class_id = c.id AND r.dog_id = p_dog_id AND r.status = 'requested'
      )
      OR EXISTS (
        SELECT 1 FROM public.entry_cart_items i
        WHERE i.cart_id = p_cart_id AND i.class_id = c.id AND i.dog_id = p_dog_id
      )
    )
  ORDER BY c.element, c.level, c.section
  LIMIT 1;

  RETURN v_other;
END;
$$;

COMMENT ON FUNCTION private.asca_level_c_conflict(uuid, uuid, uuid, uuid) IS
  'MYK9-3686: the class that keeps a dog out of p_class_id under the ASCA Level C rule, or NULL.';

REVOKE ALL ON FUNCTION private.asca_level_c_conflict(uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;

-- TG_ARGV[0] says which table this is: it decides what to leave out of the check.
CREATE FUNCTION private.refuse_asca_level_c()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_other text;
BEGIN
  v_other := private.asca_level_c_conflict(
    NEW.dog_id,
    NEW.class_id,
    CASE WHEN TG_ARGV[0] = 'entry' THEN NEW.id END,
    CASE WHEN TG_ARGV[0] = 'cart' THEN (pg_catalog.to_jsonb(NEW) ->> 'cart_id')::uuid END
  );

  IF v_other IS NOT NULL THEN
    RAISE EXCEPTION 'ASCA does not allow a Level C class and a class of another level in the same trial. This dog already has % in this trial.', v_other
      USING ERRCODE = '23514', HINT = 'asca_level_c';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.refuse_asca_level_c() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER entries_refuse_asca_level_c
  BEFORE INSERT ON public.entries
  FOR EACH ROW
  WHEN (NEW.deleted_at IS NULL
        AND coalesce(NEW.entry_status, '') <> ALL (ARRAY['withdrawn', 'scratched', 'cancelled', 'moved']))
  EXECUTE FUNCTION private.refuse_asca_level_c('entry');

-- Only a change that puts the dog into the class: a new class or dog, or a dead row coming back.
-- Scoring, check-in and payment writes on a live entry are never re-judged.
CREATE TRIGGER entries_refuse_asca_level_c_change
  BEFORE UPDATE OF class_id, dog_id, deleted_at, entry_status ON public.entries
  FOR EACH ROW
  WHEN (NEW.deleted_at IS NULL
        AND coalesce(NEW.entry_status, '') <> ALL (ARRAY['withdrawn', 'scratched', 'cancelled', 'moved'])
        AND (NEW.class_id IS DISTINCT FROM OLD.class_id
             OR NEW.dog_id IS DISTINCT FROM OLD.dog_id
             OR OLD.deleted_at IS NOT NULL
             OR coalesce(OLD.entry_status, '') = ANY (ARRAY['withdrawn', 'scratched', 'cancelled', 'moved'])))
  EXECUTE FUNCTION private.refuse_asca_level_c('entry');

CREATE TRIGGER waitlist_entries_refuse_asca_level_c
  BEFORE INSERT ON public.waitlist_entries
  FOR EACH ROW
  WHEN (NEW.status IN ('waiting', 'offered'))
  EXECUTE FUNCTION private.refuse_asca_level_c('waitlist');

CREATE TRIGGER entry_draw_requests_refuse_asca_level_c
  BEFORE INSERT ON public.entry_draw_requests
  FOR EACH ROW
  WHEN (NEW.status = 'requested')
  EXECUTE FUNCTION private.refuse_asca_level_c('draw');

CREATE TRIGGER entry_cart_items_refuse_asca_level_c
  BEFORE INSERT ON public.entry_cart_items
  FOR EACH ROW EXECUTE FUNCTION private.refuse_asca_level_c('cart');

CREATE TRIGGER entry_cart_items_refuse_asca_level_c_change
  BEFORE UPDATE OF class_id, dog_id ON public.entry_cart_items
  FOR EACH ROW
  WHEN (NEW.class_id IS DISTINCT FROM OLD.class_id OR NEW.dog_id IS DISTINCT FROM OLD.dog_id)
  EXECUTE FUNCTION private.refuse_asca_level_c('cart');

COMMIT;
