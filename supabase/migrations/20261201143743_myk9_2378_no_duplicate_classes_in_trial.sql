-- MYK9-2378: a trial may not hold two live classes with the same element, level and
-- section. Reports -> Class showed two indistinguishable "Interior Advanced" rows.
--
-- A trigger, not a unique index: on 2026-12-01 the live database held two duplicate
-- groups, both with entries on every row (Heartland Trial 1, fixed below, and the
-- three Container Novice classes of the test show "MYK9-879 TEST20261101 A AKC",
-- which MYK9-2569 removes). A unique index could not be created over them without
-- rewriting data. The trigger refuses only a write that would CREATE a duplicate
-- (insert, a change to the identity columns, or an undelete), so pre-existing pairs
-- stay editable until they are cleaned up. Known edge, accepted: restoring or cloning
-- a show that already holds a duplicate pair is refused; only that test show does.
--
-- SECURITY DEFINER because the duplicate check must see every class in the trial, and
-- the writer's RLS view may not. It is an AFTER trigger so the insert/update RLS check has
-- already admitted the write: a caller RLS would refuse never reaches the lookup, so the
-- refusal cannot be used to probe whether a class exists in a trial they cannot write to.
-- EXECUTE is revoked from every API role (a trigger needs no EXECUTE).
-- Comparison ignores case and surrounding spaces, and treats NULL and '' section alike,
-- the way the wizard's semanticKey does. Classes with no element (custom disciplines
-- named only by their title) are not checked.

BEGIN;

CREATE OR REPLACE FUNCTION private.classes_reject_duplicate_in_trial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF NEW.deleted_at IS NOT NULL OR NEW.element IS NULL OR NEW.trial_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- An update that leaves the identity and the live/deleted state alone cannot create a
  -- duplicate, so a pair that already exists is not blocked from unrelated edits.
  IF TG_OP = 'UPDATE'
     AND OLD.deleted_at IS NULL
     AND NEW.trial_id IS NOT DISTINCT FROM OLD.trial_id
     AND NEW.element IS NOT DISTINCT FROM OLD.element
     AND NEW.level IS NOT DISTINCT FROM OLD.level
     AND NEW.section IS NOT DISTINCT FROM OLD.section THEN
    RETURN NEW;
  END IF;

  -- Two concurrent inserts into one trial would each miss the other's row.
  PERFORM pg_advisory_xact_lock(hashtextextended('classes_trial_identity:' || NEW.trial_id::text, 0));

  IF EXISTS (
    SELECT 1
    FROM public.classes c
    WHERE c.trial_id = NEW.trial_id
      AND c.id <> NEW.id
      AND c.deleted_at IS NULL
      AND lower(btrim(c.element)) = lower(btrim(NEW.element))
      AND lower(btrim(coalesce(c.level, ''))) = lower(btrim(coalesce(NEW.level, '')))
      AND lower(btrim(coalesce(c.section, ''))) = lower(btrim(coalesce(NEW.section, '')))
  ) THEN
    RAISE EXCEPTION '% is already in this trial.',
      btrim(concat_ws(' ', NEW.element, NEW.level, NULLIF(btrim(coalesce(NEW.section, '')), '')))
      USING ERRCODE = '23505', HINT = 'duplicate_class_in_trial';
  END IF;

  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION private.classes_reject_duplicate_in_trial() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_classes_reject_duplicate_in_trial ON public.classes;
CREATE TRIGGER trg_classes_reject_duplicate_in_trial
  AFTER INSERT OR UPDATE OF trial_id, element, level, section, deleted_at ON public.classes
  FOR EACH ROW
  EXECUTE FUNCTION private.classes_reject_duplicate_in_trial();

-- Heartland Trial 1 carried two Interior Advanced classes (the seed's old MYK9-489
-- collision fixture; the seed already makes ...0040 Buried Excellent, MYK9-2390). Make
-- the live row match the seed, including its setup (3 hides, 1 area, 4 minutes), so
-- the class does not run Buried Excellent on Interior Advanced's settings. This is demo
-- data; its two scored dogs keep their results. A no-op if the row is gone or changed.
UPDATE public.classes
SET name = 'Buried Excellent', description = 'Buried Excellent', element = 'Buried',
    level = 'Excellent', section = NULL,
    time_limit_seconds = 240, num_hides = 3, num_areas = 1
WHERE id = 'dec1a55e-0000-0000-0000-000000000040'
  AND trial_id = 'dededede-0000-0000-0000-000000000021'
  AND deleted_at IS NULL
  AND name = 'Interior Advanced'
  AND element = 'Interior'
  AND level = 'Advanced'
  AND section IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.classes o
    WHERE o.trial_id = 'dededede-0000-0000-0000-000000000021'
      AND o.id <> 'dec1a55e-0000-0000-0000-000000000040'
      AND o.deleted_at IS NULL
      AND lower(btrim(o.element)) = 'buried'
      AND lower(btrim(coalesce(o.level, ''))) = 'excellent'
      AND btrim(coalesce(o.section, '')) = ''
  );

COMMIT;
