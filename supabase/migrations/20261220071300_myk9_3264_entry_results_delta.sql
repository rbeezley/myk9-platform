-- MYK9-3264: read only the entries that changed (id-first delta for the entry-results view).
--
-- A warm replica's incremental pull reads
--   view_authenticated_entry_results_replication WHERE show_id = S AND updated_at > T
-- and the view builds its whole row (41 subplans, the privacy mask, the cascade) for EVERY entry
-- of the show before the GREATEST(updated_at) filter applies, so a delta of one row costs the same
-- as a full read (MYK9-1369 / MYK9-1468 have the live EXPLAIN). In the Dec 20 Small run 79% of the
-- statement timeouts were these reads.
--
-- This function answers the same delta in two steps inside one request:
--   1. A cheap id set: the entries of the show that ANY input of the view's updated_at moved
--      for after p_since, found from each input's own table (the same inputs and joins as
--      entry_results_changed_since, which this mirrors).
--   2. The view is read for those ids only (v.id = ANY (ids)), with the view's own
--      `updated_at > p_since` filter still applied, so the answer is EXACTLY the rows the old read
--      returned, built for the changed entries instead of all of them.
--
-- Contract
--   RESULT = the view's delta for this caller, no more and no less. The view filters access, the
--   privacy mask and soft deletes exactly as before: this function only narrows which entries it
--   is asked about. The id set is never returned, so it is not a visibility oracle: a caller gets
--   rows of the replication view the caller could already read, and nothing else.
--   SUPERSET FOR SAFETY: the id set must contain every entry whose view updated_at is > p_since
--   (it may hold more: those are filtered out by the view's updated_at predicate). A show-wide
--   input (the show row, its visibility settings, the privacy epoch, the caller's own access
--   epoch) moves every row, so the id restriction is dropped and the read is the old one. So is an
--   unusually large set of moved people. Anything the function cannot narrow, it does not narrow.
--   PAGING: the same keyset the client used, (updated_at, id), p_limit rows (at most 1000) per
--   call. Pass the last row's updated_at and id as p_after_*; without them the page starts at
--   `updated_at > p_since`, as the first page of the old read did.
--   SHAPE: a json array of the view's rows (the replication view row as json), the same
--   columns and value formats PostgREST returns for `select *`, ordered by (updated_at, id).
--
-- SECURITY DEFINER with an empty search_path, like entry_results_changed_since: the id arms read
-- tables the caller may not (people, exhibitor_profiles). The caller's identity still comes from
-- the request's JWT claims, which is all the view reads (it is security_invoker = false itself).
--
-- Rollback: DROP FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer);
-- The client reads the view directly when this RPC is missing or fails, so the app is safe before
-- it is applied and after a rollback.

-- The entries the view's updated_at moved for after p_since, or NULL when no id set can narrow it
-- (a show-wide input moved, or a flood of people did). Separate from the page read so a test can
-- see the narrowing itself. Internal: no client role may execute it; the public function below
-- calls it as its definer.
CREATE OR REPLACE FUNCTION private.entry_results_delta_ids(p_show_id uuid, p_since timestamptz)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_since timestamptz := COALESCE(p_since, '-infinity'::timestamptz);
  v_wide boolean;
  v_moved_people uuid[];
  v_ids uuid[];
BEGIN
  -- Inputs that move EVERY row of the show (or of this caller): no id restriction can narrow them.
  v_wide :=
    EXISTS (SELECT 1 FROM public.shows s WHERE s.id = p_show_id AND s.updated_at > v_since)
    OR EXISTS (
      SELECT 1 FROM public.show_visibility_settings sv
      WHERE sv.show_id = p_show_id AND sv.updated_at > v_since
    )
    OR EXISTS (SELECT 1 FROM private.results_privacy_epoch ep WHERE ep.updated_at > v_since)
    OR COALESCE((SELECT private.entry_results_caller_access_epoch()) > v_since, false);

  IF NOT v_wide THEN
    -- The people whose own row, or whose linked exhibitor profile, moved (usually none).
    SELECT COALESCE(array_agg(m.id), '{}'::uuid[]) INTO v_moved_people
    FROM (
      SELECT p.id FROM public.people p WHERE p.updated_at > v_since
      UNION
      SELECT tp.id
      FROM public.exhibitor_profiles tep
      JOIN public.people tp ON tp.auth_user_id = tep.auth_user_id
      WHERE tep.updated_at > v_since
    ) AS m;

    -- A flood of moved people (a bulk import) is cheaper read the old way than probed id by id.
    IF cardinality(v_moved_people) > 500 THEN
      v_wide := true;
    END IF;
  END IF;

  IF NOT v_wide THEN
    SELECT COALESCE(array_agg(c.id), '{}'::uuid[]) INTO v_ids
    FROM (
      -- e: the entry's own row
      SELECT e.id FROM public.entries e
      WHERE e.show_id = p_show_id AND e.updated_at > v_since
      UNION
      -- c: the entry's class
      SELECT e.id FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      WHERE e.show_id = p_show_id AND c.updated_at > v_since
      UNION
      -- held_trial: the class's trial
      SELECT e.id FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      JOIN public.trials t ON t.id = c.trial_id
      WHERE e.show_id = p_show_id AND t.updated_at > v_since
      UNION
      -- trial_vis: the class's trial override
      SELECT e.id FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      JOIN public.trial_visibility_overrides tv ON tv.trial_id = c.trial_id
      WHERE e.show_id = p_show_id AND tv.updated_at > v_since
      UNION
      -- class_vis: the entry's class override
      SELECT e.id FROM public.entries e
      JOIN public.class_visibility_overrides cv ON cv.class_id = e.class_id
      WHERE e.show_id = p_show_id AND cv.updated_at > v_since
      UNION
      -- d: the entry's dog
      SELECT e.id FROM public.entries e
      JOIN public.dogs d ON d.id = e.dog_id
      WHERE e.show_id = p_show_id AND d.updated_at > v_since
      UNION
      -- consent: the entry's handler moved
      SELECT e.id FROM public.entries e
      WHERE cardinality(v_moved_people) > 0
        AND e.show_id = p_show_id AND e.handler_id = ANY (v_moved_people)
      UNION
      -- consent: the entry's dog owner or co-owner moved
      SELECT e.id FROM public.entries e
      JOIN public.dogs d ON d.id = e.dog_id
      WHERE cardinality(v_moved_people) > 0
        AND e.show_id = p_show_id
        AND (d.owner_id = ANY (v_moved_people) OR d.co_owner_id = ANY (v_moved_people))
    ) AS c;
  END IF;

  IF v_wide THEN
    RETURN NULL;
  END IF;
  RETURN v_ids;
END;
$$;

REVOKE ALL ON FUNCTION private.entry_results_delta_ids(uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.entry_results_delta_ids(uuid, timestamptz) FROM anon;
REVOKE ALL ON FUNCTION private.entry_results_delta_ids(uuid, timestamptz) FROM authenticated;

CREATE OR REPLACE FUNCTION public.entry_results_delta(
  p_show_id uuid,
  p_since timestamptz,
  p_after_updated_at timestamptz DEFAULT NULL,
  p_after_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 1000
)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
-- A generic plan, planned once per connection: the replication view is large, and planning it
-- afresh for every call cost more (about 12 ms) than reading the handful of rows it now returns.
-- The id set is the only parameter that changes shape, and the generic plan uses the entries
-- primary key for it.
SET plan_cache_mode = force_generic_plan
AS $$
DECLARE
  v_since timestamptz;
  v_limit integer;
  v_wide boolean;
  v_ids uuid[];
  v_result json;
BEGIN
  IF p_show_id IS NULL THEN
    RETURN '[]'::json;
  END IF;

  v_since := COALESCE(p_since, '-infinity'::timestamptz);
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 1000);

  v_ids := private.entry_results_delta_ids(p_show_id, v_since);
  v_wide := v_ids IS NULL;

  IF p_after_updated_at IS NULL OR p_after_id IS NULL THEN
    IF v_wide THEN
      SELECT COALESCE(json_agg(z ORDER BY z.updated_at, z.id), '[]'::json)
      INTO v_result
      FROM (
        SELECT v.* FROM public.view_authenticated_entry_results_replication v
        WHERE v.show_id = p_show_id AND v.updated_at > v_since
        ORDER BY v.updated_at, v.id
        LIMIT v_limit
      ) z;
    ELSE
      SELECT COALESCE(json_agg(z ORDER BY z.updated_at, z.id), '[]'::json)
      INTO v_result
      FROM (
        SELECT v.* FROM public.view_authenticated_entry_results_replication v
        WHERE v.show_id = p_show_id AND v.id = ANY (v_ids) AND v.updated_at > v_since
        ORDER BY v.updated_at, v.id
        LIMIT v_limit
      ) z;
    END IF;
  ELSE
    IF v_wide THEN
      SELECT COALESCE(json_agg(z ORDER BY z.updated_at, z.id), '[]'::json)
      INTO v_result
      FROM (
        SELECT v.* FROM public.view_authenticated_entry_results_replication v
        WHERE v.show_id = p_show_id
          AND (v.updated_at > p_after_updated_at
               OR (v.updated_at = p_after_updated_at AND v.id > p_after_id))
        ORDER BY v.updated_at, v.id
        LIMIT v_limit
      ) z;
    ELSE
      SELECT COALESCE(json_agg(z ORDER BY z.updated_at, z.id), '[]'::json)
      INTO v_result
      FROM (
        SELECT v.* FROM public.view_authenticated_entry_results_replication v
        WHERE v.show_id = p_show_id AND v.id = ANY (v_ids)
          AND (v.updated_at > p_after_updated_at
               OR (v.updated_at = p_after_updated_at AND v.id > p_after_id))
        ORDER BY v.updated_at, v.id
        LIMIT v_limit
      ) z;
    END IF;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) TO authenticated;

COMMENT ON FUNCTION public.entry_results_delta(uuid, timestamptz, timestamptz, uuid, integer) IS
  'MYK9-3264: the replication results view''s incremental page (updated_at > p_since, keyset (updated_at, id)) as a json array of view rows, built only for the entries a cheap id set says moved. Exactly the rows view_authenticated_entry_results_replication returns for the caller; the id set is never returned. A show-wide input (show, visibility settings, privacy epoch, the caller''s access epoch) or a flood of moved people drops the id restriction.';

NOTIFY pgrst, 'reload schema';
