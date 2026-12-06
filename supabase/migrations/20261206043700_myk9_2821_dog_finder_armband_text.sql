-- MYK9-2821: the exhibitor dog finder lists a dog with a suffixed armband (12A).
--
-- show_dogs_limited_view returned the armband as an integer and filtered out anything that
-- was not plain digits, so a late entry issued `12A` could not be found there, and `007`
-- would have been favorited as `7`, which matches neither the entry list nor the run-proximity
-- push key (favorites hold the armband as issued since MYK9-2820). The column is now text,
-- trimmed, exactly entries.armband. Body copied from 20261114205300 (the latest definition;
-- 20261205161900 / 20261205183700 changed only entry_queue_places_for_classes); only the
-- armband column, its filter and the ORDER BY change. Access rules and every other column
-- are unchanged. The return type changes, so the function is dropped and recreated.

BEGIN;

DROP FUNCTION public.show_dogs_limited_view(uuid, integer, integer);

CREATE FUNCTION public.show_dogs_limited_view(
  p_show_id uuid,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 1000
)
RETURNS TABLE (
  armband text,
  call_name text,
  breed text,
  handler_name text,
  class_id uuid,
  class_name text,
  trial_name text,
  trial_date date,
  check_in_status text,
  run_position integer,
  run_claim_state text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_person_id uuid;
  v_passcode boolean := false;
  -- Entries in these states are not running; a NULL status counts as live.
  v_excluded constant text[] :=
    ARRAY['withdrawn', 'scratched', 'absent', 'moved', 'not_accepted'];
BEGIN
  IF p_show_id IS NULL OR auth.uid() IS NULL THEN
    RETURN;
  END IF;

  -- A soft-deleted (or unknown) show has no roster, for anyone.
  IF NOT EXISTS (
    SELECT 1 FROM public.shows s WHERE s.id = p_show_id AND s.deleted_at IS NULL
  ) THEN
    RETURN;
  END IF;

  -- Passcode session: the claim must name this show and be the current generation.
  v_passcode :=
    (auth.jwt() -> 'app_metadata' ->> 'kind') = 'ringside_passcode'
    AND nullif(auth.jwt() -> 'app_metadata' ->> 'show_id', '') = p_show_id::text
    AND public.ringside_claim_generation_current() IS TRUE;

  SELECT p.id INTO v_person_id
  FROM public.people p
  WHERE p.auth_user_id = auth.uid()
    AND p.deleted_at IS NULL
    AND p.status = 'active'
  LIMIT 1;

  -- "Live entry" is defined ONCE, in `live`, and both the access decision and the
  -- listing read it, so the caller can never be admitted by an entry the listing
  -- would not show: not deleted, not in a non-running state, and its dog, class and
  -- trial all live.
  RETURN QUERY
  WITH live AS MATERIALIZED (
    SELECT
      e.id AS entry_id,
      e.armband AS entry_armband,
      e.handler AS entry_handler,
      e.handler_id,
      e.class_id AS entry_class_id,
      e.check_in_status AS entry_check_in,
      d.call_name AS dog_call_name,
      d.name AS dog_name,
      d.breed AS dog_breed,
      d.owner_id,
      d.co_owner_id,
      c.name AS cls_name,
      t.name AS trial_name,
      t.date AS trial_date
    FROM public.entries e
    JOIN public.dogs d ON d.id = e.dog_id AND d.deleted_at IS NULL
    LEFT JOIN public.classes c ON c.id = e.class_id AND c.deleted_at IS NULL
    LEFT JOIN public.trials t ON t.id = c.trial_id AND t.deleted_at IS NULL
    WHERE e.show_id = p_show_id
      AND e.deleted_at IS NULL
      AND (e.class_id IS NULL OR (c.id IS NOT NULL AND t.id IS NOT NULL))
      AND coalesce(e.entry_status, '') <> ALL (v_excluded)
  ),
  -- Place in line per entry, from the one function get_my_entry_queue_places also
  -- uses. Only computed for a caller the listing admits; otherwise no classes.
  qp AS MATERIALIZED (
    SELECT s.entry_id AS qp_entry_id, s.place AS qp_place, s.claim_state AS qp_claim
    FROM public.entry_queue_places_for_classes(
      CASE
        WHEN v_passcode OR v_person_id IS NOT NULL
          THEN ARRAY(SELECT DISTINCT l.entry_class_id FROM live l WHERE l.entry_class_id IS NOT NULL)
        ELSE ARRAY[]::uuid[]
      END
    ) s
  )
  SELECT
    btrim(r.entry_armband)::text,
    coalesce(nullif(btrim(r.dog_call_name), ''), r.dog_name)::text,
    r.dog_breed::text,
    r.entry_handler::text,
    r.entry_class_id,
    r.cls_name::text,
    r.trial_name::text,
    r.trial_date,
    coalesce(r.entry_check_in, 'no-status')::text,
    q.qp_place,
    q.qp_claim::text
  FROM live r
  LEFT JOIN qp q ON q.qp_entry_id = r.entry_id
  WHERE (
      v_passcode
      OR (
        v_person_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM live l
          WHERE l.handler_id = v_person_id
             OR l.owner_id = v_person_id
             OR l.co_owner_id = v_person_id
        )
      )
    )
    -- The armband as issued: '12A' and '007' are listed and returned as text, the same key
    -- a favorite made on the entry list and the run-proximity push use (MYK9-2820). An
    -- unnumbered entry and an all-zero placeholder stay out.
    AND btrim(coalesce(r.entry_armband, '')) <> ''
    AND btrim(r.entry_armband) !~ '^0+$'
  -- Numeric prefix first so 12 precedes 12A and 101; a label with no leading number last.
  ORDER BY substring(btrim(r.entry_armband) from '^[0-9]{1,9}')::integer NULLS LAST,
    btrim(r.entry_armband), r.trial_date, r.cls_name, r.entry_class_id, r.entry_id
  OFFSET greatest(coalesce(p_offset, 0), 0)
  LIMIT least(greatest(coalesce(p_limit, 1000), 1), 1000);
END;
$$;

COMMENT ON FUNCTION public.show_dogs_limited_view(uuid, integer, integer) IS
  'MYK9-1517 / MYK9-2821. Owner-approved limited view of the show''s dogs for exhibitors and passcode sessions: armband as issued (text, 12A and 007 included), call name, breed, handler name, class, check-in status, run position (place in the ringside waiting queue, NULL when not waiting) and run_claim_state (live | paper | stale, MYK9-1969). No contact, fee, payment, registration or score data. Zero rows unless the caller has a live entry in the show or a current passcode claim for it. Paged, at most 1000 rows per call.';

REVOKE ALL ON FUNCTION public.show_dogs_limited_view(uuid, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.show_dogs_limited_view(uuid, integer, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.show_dogs_limited_view(uuid, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.show_dogs_limited_view(uuid, integer, integer) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
