-- =============================================================================
-- MYK9-2770: a recorded Withdrawn RESULT settles the dog, like Absent
-- =============================================================================
-- Owner decision (Richard, 2026-12-04, reconfirmed 2026-12-05): once a judge or
-- secretary records `withdrawn` as a dog's result_status, the dog leaves the
-- running line and the outstanding count at once. No entry-status change is
-- needed. supabase/functions/_shared/runOrder.ts ACCOUNTED_RESULT_STATUSES
-- gains 'withdrawn' in the same PR; this restates it in every server reader
-- of the accounted set:
--
--   private.entry_is_accounted          NEW: the one SQL statement of
--                                       "accounted for"; everything below
--                                       reads it
--   refresh_class_scoring_state         accounted count (class completion)
--                                       copied from 20261017014900
--   handle_entry_scoring_state_change   the unscore-reopen filter skips a
--                                       settled dog, and any accounted -> owed
--                                       a run change (a cleared score or a
--                                       cleared absent/excused/disqualified/
--                                       withdrawn result) reopens a manual
--                                       Complete class; copied from
--                                       20261011003700
--   ringside_complete_stale_class       the stale-class set must match the
--                                       client's isRunnableEntry, or the RPC
--                                       answers 'changed'; copied from
--                                       20261113224300
--   private.run_order_line_state        place in line and the TV board;
--                                       copied from 20261205161900 (MYK9-2631).
--                                       The held branch stays last, as
--                                       20261205183700 (MYK9-2780) requires.
--
-- Signatures, SECURITY DEFINER, search_path and ACLs are unchanged; the ACLs
-- are restated below. No backfill: production holds no live entry with a
-- withdrawn result (checked 2026-12-05), and the entries trigger already fires
-- on a result_status change, so new ones re-derive their class.
--
-- Pinned by supabase/tests/myk9_2770_withdrawn_result_settles_test.sql and the
-- MYK9-2631 reader fixture (supabase/tests/myk9_2631_run_order_sql_readers_test.sql).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 0. "Accounted for", stated once (runOrder.ts ACCOUNTED_RESULT_STATUSES +
-- isAccountedFor): scored, or settled without a score by an absent, excused,
-- disqualified or withdrawn result. Every function below reads this, so class
-- completion, the reopen check, the stale-class sweep and the running line
-- cannot drift apart (Codex rounds 2-3 on #4868).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.entry_is_accounted(p_is_scored boolean, p_result_status text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT coalesce(p_is_scored, false)
      OR lower(btrim(coalesce(p_result_status, '')))
         IN ('absent', 'excused', 'disqualified', 'withdrawn');
$$;

COMMENT ON FUNCTION private.entry_is_accounted(boolean, text) IS
  'MYK9-2770: an entry is accounted for (no longer owes a run) when scored or settled by an absent, excused, disqualified or withdrawn result. The one SQL statement of supabase/functions/_shared/runOrder.ts ACCOUNTED_RESULT_STATUSES / isAccountedFor.';

REVOKE ALL ON FUNCTION private.entry_is_accounted(boolean, text) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 1. Class completion counts a withdrawn result as accounted
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_class_scoring_state(p_class_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_expected_count integer;
  v_accounted_count integer;
  v_scored_count integer;
  v_status_source text;
  v_is_nationals boolean;
  v_first_activity timestamptz;
  v_last_scored timestamptz;
BEGIN
  IF p_class_id IS NULL THEN
    RETURN;
  END IF;

  SELECT
    COUNT(*) FILTER (
      WHERE COALESCE(entry_status, '') NOT IN (
        'scratched', 'withdrawn', 'moved', 'not_accepted', 'absent'
      )
        AND check_in_status IS DISTINCT FROM 'pulled'
    )::integer,
    COUNT(*) FILTER (
      WHERE COALESCE(entry_status, '') NOT IN (
        'scratched', 'withdrawn', 'moved', 'not_accepted', 'absent'
      )
        AND check_in_status IS DISTINCT FROM 'pulled'
        AND private.entry_is_accounted(is_scored, result_status)
    )::integer,
    COUNT(*) FILTER (WHERE is_scored = true)::integer
  INTO v_expected_count, v_accounted_count, v_scored_count
  FROM public.entries
  WHERE class_id = p_class_id
    AND deleted_at IS NULL;

  -- When the class actually ran. LEAST ignores NULLs, so either recorded
  -- moment of a dog counts toward the start.
  SELECT
    MIN(LEAST(ring_entry_time, scoring_completed_at)),
    MAX(scoring_completed_at) FILTER (WHERE is_scored = true)
  INTO v_first_activity, v_last_scored
  FROM public.entries
  WHERE class_id = p_class_id
    AND deleted_at IS NULL;

  SELECT status_source
  INTO v_status_source
  FROM public.classes
  WHERE id = p_class_id;

  IF v_status_source = 'manual' THEN
    UPDATE public.classes
    SET scored_count = v_scored_count
    WHERE id = p_class_id
      AND scored_count IS DISTINCT FROM v_scored_count;

    UPDATE public.entries
    SET final_placement = NULL
    WHERE class_id = p_class_id
      AND deleted_at IS NOT NULL
      AND final_placement IS NOT NULL;

    -- MYK9-1230: a class completed by hand still owes its placements once every
    -- expected dog is accounted for. Status stays the human's. Nothing here
    -- runs while the class is partly scored, so it keeps the placements it has.
    IF v_expected_count > 0 AND v_accounted_count = v_expected_count THEN
      SELECT s.is_nationals
      INTO v_is_nationals
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
      JOIN public.shows s ON s.id = t.show_id
      WHERE c.id = p_class_id;

      PERFORM public.recalculate_class_placements(ARRAY[p_class_id], COALESCE(v_is_nationals, false));
    END IF;

    RETURN;
  END IF;

  IF v_expected_count = 0 THEN
    UPDATE public.classes
    SET
      status = 'upcoming',
      scored_count = v_scored_count,
      is_scoring_finalized = false,
      actual_start_time = NULL,
      actual_end_time = NULL
    WHERE id = p_class_id
      AND (status IS DISTINCT FROM 'upcoming'
           OR scored_count IS DISTINCT FROM v_scored_count
           OR is_scoring_finalized IS DISTINCT FROM false
           OR actual_start_time IS NOT NULL
           OR actual_end_time IS NOT NULL);

    UPDATE public.entries
    SET final_placement = NULL
    WHERE class_id = p_class_id
      AND final_placement IS NOT NULL;
  ELSIF v_accounted_count = v_expected_count THEN
    SELECT s.is_nationals
    INTO v_is_nationals
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
    JOIN public.shows s ON s.id = t.show_id
    WHERE c.id = p_class_id;

    UPDATE public.classes
    SET
      status = 'completed',
      scored_count = v_scored_count,
      is_scoring_finalized = true,
      reopened_after_closeout_at = NULL,
      actual_start_time = COALESCE(actual_start_time, v_first_activity, now()),
      -- Never before the start: a start from now() can postdate a backdated
      -- score that arrives later by offline sync.
      actual_end_time = GREATEST(
        COALESCE(actual_end_time, v_last_scored, now()),
        COALESCE(actual_start_time, v_first_activity, now())
      )
    WHERE id = p_class_id
      AND (status IS DISTINCT FROM 'completed'
           OR scored_count IS DISTINCT FROM v_scored_count
           OR is_scoring_finalized IS DISTINCT FROM true
           OR reopened_after_closeout_at IS NOT NULL
           OR actual_start_time IS NULL
           OR actual_end_time IS NULL);

    PERFORM public.recalculate_class_placements(ARRAY[p_class_id], COALESCE(v_is_nationals, false));
  ELSIF v_accounted_count > 0 THEN
    UPDATE public.classes
    SET
      status = 'in_progress',
      scored_count = v_scored_count,
      is_scoring_finalized = false,
      actual_start_time = COALESCE(actual_start_time, v_first_activity, now()),
      actual_end_time = NULL
    WHERE id = p_class_id
      AND (status IS DISTINCT FROM 'in_progress'
           OR scored_count IS DISTINCT FROM v_scored_count
           OR is_scoring_finalized IS DISTINCT FROM false
           OR actual_start_time IS NULL
           OR actual_end_time IS NOT NULL);

    UPDATE public.entries
    SET final_placement = NULL
    WHERE class_id = p_class_id
      AND final_placement IS NOT NULL;
  ELSE
    UPDATE public.classes
    SET
      status = 'upcoming',
      scored_count = v_scored_count,
      is_scoring_finalized = false,
      actual_start_time = NULL,
      actual_end_time = NULL
    WHERE id = p_class_id
      AND (status IS DISTINCT FROM 'upcoming'
           OR scored_count IS DISTINCT FROM v_scored_count
           OR is_scoring_finalized IS DISTINCT FROM false
           OR actual_start_time IS NOT NULL
           OR actual_end_time IS NOT NULL);

    UPDATE public.entries
    SET final_placement = NULL
    WHERE class_id = p_class_id
      AND final_placement IS NOT NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_class_scoring_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_class_scoring_state(uuid) TO service_role;

COMMENT ON FUNCTION public.refresh_class_scoring_state(uuid) IS
  'Derives class completion from non-deleted entries. Expected entries exclude '
  'scratched, withdrawn, moved, not_accepted, absent, and pulled rows; '
  'accounted entries are scored or have result_status absent/excused/disqualified/withdrawn (MYK9-356, MYK9-1011, MYK9-2770). '
  'A derived class also gets actual_start_time / actual_end_time from its '
  'entries'' ring-entry and scoring times; a manual class keeps its own status '
  'and times, but is still placed once every expected entry is accounted for (MYK9-1230).';

-- -----------------------------------------------------------------------------
-- 2. Clearing a score on a dog with a withdrawn result does not reopen the class
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_entry_scoring_state_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_expected boolean;
  v_class_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.refresh_class_scoring_state(OLD.class_id);
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.class_id IS NOT NULL THEN
      v_is_expected := (
        NEW.deleted_at IS NULL
        AND COALESCE(NEW.entry_status, '') NOT IN (
          'scratched', 'withdrawn', 'moved', 'not_accepted', 'absent'
        )
        AND NEW.check_in_status IS DISTINCT FROM 'pulled'
      );

      IF v_is_expected THEN
        SELECT status
        INTO v_class_status
        FROM public.classes
        WHERE id = NEW.class_id;

        IF v_class_status = 'completed' THEN
          UPDATE public.classes
          SET
            status_source = 'derived',
            reopened_after_closeout_at = now()
          WHERE id = NEW.class_id;
        END IF;
      END IF;

      PERFORM public.refresh_class_scoring_state(NEW.class_id);
    END IF;

    RETURN NEW;
  END IF;

  IF OLD.class_id IS DISTINCT FROM NEW.class_id THEN
    PERFORM public.refresh_class_scoring_state(OLD.class_id);
  END IF;

  -- MYK9-1086: a score reset in a completed class reopens it, exactly like a
  -- late expected entry above. Without this a class the secretary marked
  -- Complete by hand (status_source = 'manual') stayed Complete with a dog
  -- unscored, because the derivation skips manual classes. Only the
  -- accounted -> owed-a-run edge reopens (MYK9-2770: a cleared score, or a
  -- cleared absent/excused/disqualified/withdrawn result): scoring more dogs
  -- into a manually closed class still leaves it closed
  -- (class_status_auto_derivation_test 3.2).
  IF NEW.class_id IS NOT NULL
     AND NEW.class_id IS NOT DISTINCT FROM OLD.class_id
     AND NEW.deleted_at IS NULL
     -- Same expected-entry filter as the late-entry branch: clearing a stale
     -- score on a scratched or pulled dog is not a dog owed a run.
     AND COALESCE(NEW.entry_status, '') NOT IN (
       'scratched', 'withdrawn', 'moved', 'not_accepted', 'absent'
     )
     AND NEW.check_in_status IS DISTINCT FROM 'pulled'
     AND private.entry_is_accounted(OLD.is_scored, OLD.result_status)
     AND NOT private.entry_is_accounted(NEW.is_scored, NEW.result_status) THEN
    UPDATE public.classes
    SET
      status_source = 'derived',
      reopened_after_closeout_at = now()
    WHERE id = NEW.class_id
      AND status = 'completed';
  END IF;

  PERFORM public.refresh_class_scoring_state(NEW.class_id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_entry_scoring_state_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_entry_scoring_state_change() TO service_role;

-- -----------------------------------------------------------------------------
-- 3. The stale-class sweep does not mark a withdrawn-result dog absent
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ringside_complete_stale_class(
  p_class_id uuid,
  p_expected_entry_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_show_id uuid;
  v_club_id uuid;
  v_caller_person_id uuid;
  v_is_manager boolean;
  v_is_assigned_judge boolean;
  v_claim_kind text;
  v_claim_show_id text;
  v_claim_role text;
  v_claim_person_id uuid;
  v_has_judge_claim boolean;
  v_status_source text;
  v_class_status text;
  v_current uuid[];
  v_expected uuid[];
  v_any_in_ring boolean;
BEGIN
  -- 1. Class context (unlocked: the class row is locked after the entry rows).
  SELECT tr.show_id
    INTO v_show_id
    FROM public.classes c
    JOIN public.trials tr ON tr.id = c.trial_id
   WHERE c.id = p_class_id
     AND c.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class % not found', p_class_id USING errcode = 'P0002';
  END IF;

  SELECT s.club_id INTO v_club_id FROM public.shows s WHERE s.id = v_show_id;
  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'Class % has no show/club context', p_class_id USING errcode = '42501';
  END IF;

  -- 2. Caller identity (NULL person for a passcode/anon session).
  SELECT p.id INTO v_caller_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
   LIMIT 1;

  -- 3. Authorization tiers, as ringside_update_entry (no steward tier).
  v_is_manager :=
    public.is_site_admin()
    OR public.is_trial_secretary(v_club_id)
    OR public.is_club_admin(v_club_id);

  v_is_assigned_judge := v_caller_person_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.judge_assignments ja
     WHERE ja.person_id = v_caller_person_id
       AND ja.class_id = p_class_id
       AND ja.status IN ('confirmed', 'invited')
  );

  v_claim_kind := (SELECT auth.jwt()) -> 'app_metadata' ->> 'kind';
  v_claim_show_id := nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'show_id'), '');
  v_claim_role := (SELECT auth.jwt()) -> 'app_metadata' ->> 'ringside_role';
  v_claim_person_id := nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'ringside_person_id'), '')::uuid;
  v_has_judge_claim :=
    v_claim_kind = 'ringside_passcode'
    AND v_claim_show_id IS NOT NULL
    AND v_claim_show_id = v_show_id::text
    AND v_claim_role IN ('judge', 'admin');

  IF v_has_judge_claim
     AND NOT (v_is_manager OR v_is_assigned_judge)
     AND public.ringside_claim_generation_current() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Passcode has been regenerated; re-enter a new code'
      USING errcode = '42501';
  END IF;

  IF v_has_judge_claim AND v_claim_role = 'judge'
     AND NOT (v_is_manager OR v_is_assigned_judge)
     AND NOT public._ringside_judge_in_scope(p_class_id, v_claim_person_id) THEN
    PERFORM public._ringside_raise_class_out_of_scope(p_class_id);
  END IF;

  IF NOT (v_is_manager OR v_is_assigned_judge OR v_has_judge_claim) THEN
    RAISE EXCEPTION 'Not authorized to complete class %', p_class_id
      USING errcode = '42501';
  END IF;

  -- 4. Lock, in the scoring path's order: the class's unscored entry rows first, so
  -- a score landing now waits and is not overwritten, then the class row.
  PERFORM e.id
     FROM public.entries e
    WHERE e.class_id = p_class_id
      AND e.deleted_at IS NULL
      AND coalesce(e.entry_status, '') NOT IN
          ('withdrawn', 'scratched', 'absent', 'moved', 'not_accepted')
      AND e.check_in_status IS DISTINCT FROM 'pulled'
      AND NOT private.entry_is_accounted(e.is_scored, e.result_status)
      FOR UPDATE OF e;

  SELECT c.status_source, c.status
    INTO v_status_source, v_class_status
    FROM public.classes c
   WHERE c.id = p_class_id
     FOR UPDATE OF c;

  -- 4b. Only now read the set to compare. The read above locked the rows that existed
  -- then; a day-of entry an official added between that read and the class lock is
  -- not among them, so the set is re-read (a new statement sees it) and compared
  -- against what the judge was shown. Same predicate as the lock above.
  SELECT coalesce(array_agg(s.id ORDER BY s.id), '{}'::uuid[]),
         coalesce(bool_or(s.in_ring), false)
    INTO v_current, v_any_in_ring
    FROM (
      SELECT e.id,
             (e.is_in_ring IS TRUE OR e.check_in_status = 'in-ring') AS in_ring
        FROM public.entries e
       WHERE e.class_id = p_class_id
         AND e.deleted_at IS NULL
         AND coalesce(e.entry_status, '') NOT IN
             ('withdrawn', 'scratched', 'absent', 'moved', 'not_accepted')
         AND e.check_in_status IS DISTINCT FROM 'pulled'
         AND NOT private.entry_is_accounted(e.is_scored, e.result_status)
    ) s;

  -- A class a secretary cancelled or reset, or one with a dog in the ring, is
  -- not stale: refuse with no dogs to offer.
  IF v_class_status IS DISTINCT FROM 'in_progress' OR v_any_in_ring THEN
    RETURN jsonb_build_object('ok', false, 'current_entry_ids', '[]'::jsonb,
      'reason', CASE WHEN v_class_status IS DISTINCT FROM 'in_progress'
                     THEN 'not_in_progress' ELSE 'in_ring' END);
  END IF;

  SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}'::uuid[])
    INTO v_expected
    FROM unnest(coalesce(p_expected_entry_ids, '{}'::uuid[])) AS x;

  IF cardinality(v_expected) = 0 OR v_expected IS DISTINCT FROM v_current THEN
    RETURN jsonb_build_object('ok', false, 'current_entry_ids', to_jsonb(v_current),
      'reason', 'changed');
  END IF;

  -- 5. Mark exactly those entries absent: what the Absent chip writes (zero time,
  -- zero counts, "Absent" reason, scoring_started_at untouched).
  UPDATE public.entries e
     SET result_status = 'absent',
         is_scored = true,
         search_time_seconds = 0,
         area1_time_seconds = NULL,
         area2_time_seconds = NULL,
         area3_time_seconds = NULL,
         area4_time_seconds = NULL,
         total_correct_finds = 0,
         total_incorrect_finds = 0,
         total_faults = 0,
         no_finish_count = 0,
         points_earned = 0,
         disqualification_reason = 'Absent',
         scoring_completed_at = now()
   WHERE e.id = ANY (v_current);

  -- 6. A hand-set status is never derived; complete it here, in the same
  -- transaction. A derived class completes through the entries trigger above.
  IF v_status_source = 'manual' THEN
    UPDATE public.classes SET status = 'completed' WHERE id = p_class_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'marked_count', cardinality(v_current));
END;
$$;

REVOKE ALL ON FUNCTION public.ringside_complete_stale_class(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ringside_complete_stale_class(uuid, uuid[]) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. The running line (place in line, TV board) leaves a withdrawn result out
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.run_order_line_state(
  p_entry_status text,
  p_check_in_status text,
  p_result_status text,
  p_is_scored boolean,
  p_is_in_ring boolean,
  p_held boolean
)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  WITH f AS (
    SELECT lower(btrim(coalesce(p_entry_status, ''))) AS lifecycle,
           lower(btrim(coalesce(p_check_in_status, 'no-status'))) AS check_in,
           lower(btrim(coalesce(p_result_status, ''))) AS result
  ),
  s AS (
    SELECT CASE
             -- settled elsewhere or declined: not a dog of this class
             WHEN lifecycle IN ('moved', 'not_accepted', 'rejected') THEN NULL
             -- not running, by precedence (R1-a): withdrawn, absent, pulled
             WHEN lifecycle IN ('withdrawn', 'cancelled') THEN NULL
             WHEN lifecycle = 'absent' OR result = 'absent' THEN NULL
             WHEN lifecycle = 'scratched' OR check_in = 'pulled' THEN NULL
             -- Pending (PENDING_ENTRY_STATUSES): listed, no place in line
             WHEN lifecycle IN ('submitted', 'pending', 'draft', 'no-status',
                                'pending-payment', 'paid', 'promotion-expired') THEN NULL
             -- accounted: scored, or an absent/excused/disqualified/withdrawn result
             -- (a withdrawn result settles the dog like absent, MYK9-2770)
             WHEN private.entry_is_accounted(p_is_scored, result) THEN NULL
             -- held for a registration number (MYK9-1162)
             WHEN coalesce(p_held, false) THEN NULL
             -- the queue status: the check-in, else the lifecycle word ('' = none yet)
             ELSE coalesce(nullif(check_in, ''),
                           CASE WHEN lifecycle IN ('accepted', '') THEN '' ELSE lifecycle END)
           END AS status
      FROM f
  )
  SELECT CASE
           WHEN status IS NULL THEN NULL
           -- WAITING_STATUSES, the allowlist; '' (no status yet) is in line
           WHEN status <> '' AND status NOT IN (
             'no-status', 'checked-in', 'at-gate', 'come-to-gate', 'conflict', 'in-ring',
             'draft', 'submitted', 'paid', 'confirmed', 'scheduled', 'pending-payment',
             'promotion-expired', 'move-up-requested', 'competing'
           ) THEN NULL
           WHEN coalesce(p_is_in_ring, false) OR status IN ('in-ring', 'competing') THEN 'in_ring'
           ELSE 'waiting'
         END
    FROM s;
$$;

REVOKE ALL ON FUNCTION private.run_order_line_state(text, text, text, boolean, boolean, boolean)
  FROM PUBLIC, anon, authenticated;

COMMIT;
