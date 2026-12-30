-- MYK9-3826: the class combinations UKC Nosework forbids, refused like the ASCA Level C rule.
--
-- UKC Official Nosework Rulebook (effective 2020-01-01, revised 2021-10-15), Ch. 1 §13, within one
-- trial:
--   * not both the A and B sections of one class;
--   * not the A section of two classes in one element;
--   * not the B section of Advanced or higher with the A section of a lower level in that element.
-- Handler Discrimination counts as an element.
--
-- The MYK9-3686 triggers and hold_cart_spots (20261228052300) already call one conflict function
-- on every way in: online, mail-in, move-up, wait list, random draw, cart and Pay. This replaces
-- that function's rule with one that knows both registries, so none of them change. The functions
-- keep their ASCA names, and Pay still reports 'asca level c', which no caller reads.
--
-- Deploy order: push before or with the front end. No functions. Existing rows are not re-checked.
-- Behavioral test: supabase/tests/myk9_3826_ukc_class_mix_test.sql.
-- Rollback: restore private.asca_level_c_conflict and private.refuse_asca_level_c from
--           20261228052300, then drop private.class_pair_refused.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- Whether a dog may not hold both classes in one trial. The class step applies the same rule.
CREATE FUNCTION private.class_pair_refused(
  p_registry text,
  p_element text,
  p_level text,
  p_section text,
  p_other_element text,
  p_other_level text,
  p_other_section text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  WITH pair AS (
    SELECT
      lower(btrim(coalesce(p_element, ''))) AS element,
      lower(btrim(coalesce(p_level, ''))) AS level,
      upper(btrim(coalesce(p_section, ''))) AS section,
      lower(btrim(coalesce(p_other_element, ''))) AS other_element,
      lower(btrim(coalesce(p_other_level, ''))) AS other_level,
      upper(btrim(coalesce(p_other_section, ''))) AS other_section
  ), ranked AS (
    SELECT pair.*,
      -- Handler Discrimination calls its third level Excellent.
      pg_catalog.array_position(ladder, pg_catalog.replace(pair.level, 'excellent', 'superior')) AS rank,
      pg_catalog.array_position(
        ladder, pg_catalog.replace(pair.other_level, 'excellent', 'superior')
      ) AS other_rank
    FROM pair,
      (VALUES (ARRAY['novice', 'advanced', 'superior', 'master', 'elite'])) AS l(ladder)
  )
  SELECT coalesce(CASE p_registry
    WHEN 'ASCA' THEN level <> other_level AND 'C' IN (section, other_section)
    WHEN 'UKC' THEN
      element = other_element
      AND section IN ('A', 'B') AND other_section IN ('A', 'B')
      AND (
        level = other_level
        OR (section = 'A' AND other_section = 'A')
        OR (section = 'B' AND other_section = 'A' AND rank > other_rank)
        OR (section = 'A' AND other_section = 'B' AND other_rank > rank)
      )
    ELSE false
  END, false)
  FROM ranked;
$$;

REVOKE ALL ON FUNCTION private.class_pair_refused(text, text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.asca_level_c_conflict(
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
  v_registry text;
  v_element text;
  v_level text;
  v_section text;
  v_other text;
BEGIN
  SELECT c.trial_id, t.registry_id, c.element, c.level, c.section
  INTO v_trial_id, v_registry, v_element, v_level, v_section
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = p_class_id
    AND t.registry_id IN ('ASCA', 'UKC');  -- MYK9-3826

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
      AND private.asca_entry_holds(e.entry_status, e.check_in_status)
  ) THEN
    RETURN NULL;
  END IF;

  SELECT concat_ws(' ', c.element, c.level, nullif(c.section, ''))
  INTO v_other
  FROM public.classes c
  WHERE c.trial_id = v_trial_id
    AND c.id <> p_class_id
    -- MYK9-3826: the rule itself, per registry.
    AND private.class_pair_refused(
      v_registry, v_element, v_level, v_section, c.element, c.level, c.section
    )
    AND (
      EXISTS (
        SELECT 1 FROM public.entries e
        WHERE e.class_id = c.id AND e.dog_id = p_dog_id AND e.deleted_at IS NULL
          AND e.id IS DISTINCT FROM p_exclude_entry_id
          -- MYK9-3826: moving a class change back restores the old entry while the new one
          -- is still there; the new one is on its way out, so it holds nothing against it.
          AND (p_exclude_entry_id IS NULL OR e.moved_from_entry_id IS DISTINCT FROM p_exclude_entry_id)
          AND private.asca_entry_holds(e.entry_status, e.check_in_status)
      )
      OR EXISTS (
        SELECT 1 FROM public.cart_spot_holds h
        JOIN public.entry_cart_items hi ON hi.id = h.cart_item_id
        WHERE h.class_id = c.id AND hi.dog_id = p_dog_id
          AND h.released_at IS NULL AND h.expires_at > now()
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
  'MYK9-3686, MYK9-3826: the class that keeps a dog out of p_class_id under the ASCA Level C or UKC class rules, or NULL.';

CREATE OR REPLACE FUNCTION private.refuse_asca_level_c()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_other text;
BEGIN
  IF TG_ARGV[0] = 'entry' THEN
    -- MYK9-3826: an upsert of a row that exists fires the INSERT trigger first. The UPDATE
    -- trigger judges it, so scoring or check-in sent that way is never refused here.
    IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.entries e WHERE e.id = NEW.id) THEN
      RETURN NEW;
    END IF;

    IF NEW.deleted_at IS NOT NULL
       OR NOT private.asca_entry_holds(NEW.entry_status, NEW.check_in_status) THEN
      RETURN NEW;
    END IF;
    -- Only a change that puts the dog into the class is judged: a new class or dog, or an ended
    -- row coming back. Scoring, check-in and payment writes on a held entry never are.
    IF TG_OP = 'UPDATE' THEN
      IF NEW.class_id IS NOT DISTINCT FROM OLD.class_id
         AND NEW.dog_id IS NOT DISTINCT FROM OLD.dog_id
         AND OLD.deleted_at IS NULL
         AND private.asca_entry_holds(OLD.entry_status, OLD.check_in_status) THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;

  v_other := private.asca_level_c_conflict(
    NEW.dog_id,
    NEW.class_id,
    CASE WHEN TG_ARGV[0] = 'entry' THEN NEW.id END,
    CASE WHEN TG_ARGV[0] = 'cart' THEN (pg_catalog.to_jsonb(NEW) ->> 'cart_id')::uuid END
  );

  IF v_other IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.classes c JOIN public.trials t ON t.id = c.trial_id
      WHERE c.id = NEW.class_id AND t.registry_id = 'UKC'
    ) THEN
      RAISE EXCEPTION 'UKC does not allow this class with % in the same trial, and this dog already has it.', v_other
        USING ERRCODE = '23514', HINT = 'ukc_class_mix';
    END IF;
    RAISE EXCEPTION 'ASCA does not allow a Level C class and a class of another level in the same trial. This dog already has % in this trial.', v_other
      USING ERRCODE = '23514', HINT = 'asca_level_c';
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
