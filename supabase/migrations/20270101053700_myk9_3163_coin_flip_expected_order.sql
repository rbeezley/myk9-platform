-- MYK9-3163: a coin flip can be saved with no connection and sent later, so
-- set_class_tie_order checks what order the caller saw when it was flipped.
--
-- p_expected_ids:
--   NULL (default)  no expectation (older app builds);
--   '{}'            the caller saw no recorded order for this tie;
--   an array        the caller saw this recorded order and is correcting it.
-- For every caller, a call whose p_entry_ids is already the recorded order does
-- nothing and succeeds, and a change to a recorded order of a class whose results
-- are posted is refused with MK022. A recorded order that differs from a given
-- p_expected_ids is refused with MK021. A refusal writes nothing.
--
-- The function body is the 20261029043900 one plus those checks, and ranks a
-- timed class as recalculate_class_placements does (no time, no rank). The
-- two-argument signature is dropped so a call with two named arguments still resolves to one
-- function.
--
-- Deploy: this migration BEFORE the front end that sends p_expected_ids.

BEGIN;

DROP FUNCTION IF EXISTS public.set_class_tie_order(uuid, uuid[]);

CREATE FUNCTION public.set_class_tie_order(
  p_class_id uuid,
  p_entry_ids uuid[],
  p_expected_ids uuid[] DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_trial_id uuid;
  v_is_nationals boolean;
  v_timed boolean;
  v_released boolean;
  v_given integer;
  v_keys integer;
  v_group integer;
  v_version integer;
  v_rank bigint;
  v_current uuid[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to record a tie.' USING ERRCODE = '42501';
  END IF;

  v_given := cardinality(coalesce(p_entry_ids, '{}'::uuid[]));
  IF v_given < 2
     OR v_given <> (SELECT count(DISTINCT id) FROM unnest(p_entry_ids) AS id WHERE id IS NOT NULL) THEN
    RAISE EXCEPTION 'Give each tied entry once, at least two of them.' USING ERRCODE = '22023';
  END IF;

  SELECT c.trial_id, c.results_released_at IS NOT NULL INTO v_trial_id, v_released
  FROM public.classes c
  WHERE c.id = p_class_id AND c.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That class no longer exists.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT coalesce((SELECT public.can_manage_trial(v_trial_id)), false) THEN
    RAISE EXCEPTION 'You do not manage the show this class belongs to.' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(s.is_nationals, false), coalesce(private.trial_type_is_timed(t.trial_type), false)
    INTO v_is_nationals, v_timed
  FROM public.trials t JOIN public.shows s ON s.id = t.show_id
  WHERE t.id = v_trial_id;

  -- Lock order (Codex review of 6cbd46088): a scoring write holds its entry
  -- row and then wants this class row, so waiting here for an entry row while
  -- holding the class row could deadlock. Entry rows are therefore taken
  -- NOWAIT: a score being saved in this class at this instant makes the call
  -- fail with 55P03 (retryable; the offline queue retries it) instead.
  BEGIN
    PERFORM 1 FROM public.entries e
    WHERE e.class_id = p_class_id
    ORDER BY e.id
    FOR UPDATE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'A score in this class is being saved right now. Try again.'
      USING ERRCODE = '55P03';
  END;

  -- Every given id is a placed-eligible entry of this class, and they share
  -- one set of ranking keys...
  SELECT count(DISTINCT (
           CASE WHEN v_is_nationals THEN e.points_earned END,
           CASE WHEN NOT v_is_nationals THEN e.total_faults END,
           e.search_time_seconds))
    INTO v_keys
  FROM public.entries e
  WHERE e.id = ANY (p_entry_ids)
    AND e.class_id = p_class_id
    AND e.deleted_at IS NULL
    AND e.is_scored = true
    AND e.result_status = 'qualified'
    AND (NOT v_timed OR e.search_time_seconds > 0)
  HAVING count(*) = v_given;

  -- ...and no other placed-eligible entry of the class shares them.
  IF v_keys = 1 THEN
    SELECT count(*) INTO v_group
    FROM public.entries e
    JOIN public.entries g ON g.id = p_entry_ids[1]
    WHERE e.class_id = p_class_id
      AND e.deleted_at IS NULL
      AND e.is_scored = true
      AND e.result_status = 'qualified'
      AND (NOT v_timed OR e.search_time_seconds > 0)
      AND (CASE WHEN v_is_nationals THEN e.points_earned END)
            IS NOT DISTINCT FROM (CASE WHEN v_is_nationals THEN g.points_earned END)
      AND (CASE WHEN NOT v_is_nationals THEN e.total_faults END)
            IS NOT DISTINCT FROM (CASE WHEN NOT v_is_nationals THEN g.total_faults END)
      AND e.search_time_seconds IS NOT DISTINCT FROM g.search_time_seconds;
  END IF;

  IF v_keys IS DISTINCT FROM 1 OR v_group IS DISTINCT FROM v_given THEN
    RAISE EXCEPTION 'These entries are not one exact tie in this class.'
      USING ERRCODE = 'MK016',
            HINT = 'Give every placed entry with the same score and time, and only those.';
  END IF;

  -- Below the ribbons there is no flip: the dogs share the competition rank
  -- (recalculate_class_placements). A group that reaches 4th is a ribbon tie.
  SELECT r.competition_rank INTO v_rank
  FROM (
    SELECT e.id,
           RANK() OVER (
             ORDER BY
               CASE WHEN v_is_nationals THEN e.points_earned END DESC NULLS LAST,
               CASE WHEN NOT v_is_nationals THEN e.total_faults END ASC NULLS LAST,
               e.search_time_seconds ASC NULLS LAST
           ) AS competition_rank
    FROM public.entries e
    WHERE e.class_id = p_class_id
      AND e.deleted_at IS NULL
      AND e.is_scored = true
      AND e.result_status = 'qualified'
      AND (NOT v_timed OR e.search_time_seconds > 0)
  ) r
  WHERE r.id = p_entry_ids[1];
  IF v_rank > 4 THEN
    RAISE EXCEPTION 'This tie is for place %, below the ribbons: the dogs share the placement and no coin flip is needed.', v_rank
      USING ERRCODE = 'MK017';
  END IF;

  -- MYK9-3163: what may replace what. Read under the class and entry locks
  -- above, so nothing can record or post between these checks and the write. An
  -- order is "recorded" only when every dog of the tie holds its own tiebreak;
  -- anything else reads as not recorded ('{}').
  SELECT CASE
           WHEN count(e.placement_tiebreak) = v_given
            AND count(DISTINCT e.placement_tiebreak) = v_given
           THEN array_agg(e.id ORDER BY e.placement_tiebreak)
           ELSE '{}'::uuid[]
         END
    INTO v_current
  FROM public.entries e
  WHERE e.id = ANY (p_entry_ids);

  -- Already so: a queued flip sent twice (the first answer was lost).
  IF v_current = p_entry_ids THEN
    SELECT c.version INTO v_version FROM public.classes c WHERE c.id = p_class_id;
    RETURN v_version;
  END IF;

  -- Every caller, with or without an expectation: posted results are not
  -- reordered. Releasing a class updates its row, so the flag read under the
  -- lock above is current.
  IF v_released AND v_current <> '{}'::uuid[] THEN
    RAISE EXCEPTION 'The results of this class are posted, so the coin flip cannot be changed.'
      USING ERRCODE = 'MK022';
  END IF;

  -- A caller that says what it saw is refused when that is no longer so.
  IF p_expected_ids IS NOT NULL AND v_current IS DISTINCT FROM p_expected_ids THEN
    RAISE EXCEPTION 'This tie was recorded differently since this coin flip was saved.'
      USING ERRCODE = 'MK021',
            HINT = 'Open the class, look at the recorded order, and change it there if it is wrong.';
  END IF;

  UPDATE public.entries e
     SET placement_tiebreak = o.ord::smallint
    FROM unnest(p_entry_ids) WITH ORDINALITY AS o(id, ord)
   WHERE e.id = o.id
     AND e.placement_tiebreak IS DISTINCT FROM o.ord::smallint;

  PERFORM public.refresh_class_scoring_state(p_class_id);

  SELECT c.version INTO v_version FROM public.classes c WHERE c.id = p_class_id;
  RETURN v_version;
END;
$$;

COMMENT ON FUNCTION public.set_class_tie_order(uuid, uuid[], uuid[]) IS
  'MYK9-1473: record the coin flip that decides an exact tie. p_entry_ids must be the whole tie group (every placed-eligible entry of the class with the same ranking keys), in finishing order; refused with MK016 otherwise, and with MK017 for a tie below 4th (no flip needed). MYK9-3163: when p_expected_ids is given it is the recorded order the caller saw (''{}'' for none); a different recorded order is refused with MK021, For every caller an order already recorded is a no-op, and changing a recorded order of a posted class is refused with MK022. Show managers only (can_manage_trial). Re-derives the class. Returns the class version.';

REVOKE ALL ON FUNCTION public.set_class_tie_order(uuid, uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_class_tie_order(uuid, uuid[], uuid[]) TO authenticated;

COMMIT;
