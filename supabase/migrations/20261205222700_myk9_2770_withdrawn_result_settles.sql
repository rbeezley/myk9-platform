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
--                                       20261205214100 (MYK9-2785's live-judge
--                                       check, kept as it is)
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
-- The exhibitor entry views (section 5) call it in their select list, and a signed-in
-- reader is refused the call otherwise. It is a pure function of its two arguments and reads no table.
GRANT EXECUTE ON FUNCTION private.entry_is_accounted(boolean, text) TO authenticated, service_role;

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

  -- 2. Authorization tiers, as ringside_update_entry (no steward tier).
  v_is_manager :=
    public.is_site_admin()
    OR public.is_trial_secretary(v_club_id)
    OR public.is_club_admin(v_club_id);

  -- The shared judge predicate (private.can_judge_score_show), as ringside_update_entry: an
  -- invited or confirmed assignment to this class, held by the caller's LIVE person record. A
  -- passcode/anon session resolves to no person and is false here.
  v_is_assigned_judge := private.can_judge_score_show(v_show_id, p_class_id);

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

-- -----------------------------------------------------------------------------
-- 5. The exhibitor's own copy reads the same rule (Codex round 5 on #4868)
-- -----------------------------------------------------------------------------
-- is_finished (MYK9-2786) is the unmasked "done" flag the exhibitor screens read. It now
-- reads private.entry_is_accounted, so a recorded Withdrawn result takes the dog out of
-- line for the exhibitor too. Both views are copied verbatim from
-- 20261205211300_myk9_2786_entry_is_finished.sql (their latest definition) with only the
-- is_finished expression and its comments changed; security_invoker = false is carried
-- inline, ACLs are preserved by CREATE OR REPLACE. The epoch stamp moves every replica
-- row once, so a dog already holding a withdrawn result picks the new value up.
CREATE OR REPLACE VIEW public.view_authenticated_entry_results
  WITH (security_invoker = false)
AS
WITH caller_context AS MATERIALIZED (
  -- MYK9-1757: explicit columns (the view lint bans SELECT * in a new view migration); these are
  -- the 13 columns the function returns (20260830240000, its latest definition).
  SELECT
    c.auth_user_id,
    c.person_id,
    c.is_site_admin,
    c.has_manager_role,
    c.managed_club_ids,
    c.managed_show_ids,
    c.assigned_class_ids,
    c.steward_show_ids,
    c.steward_club_ids,
    c.claim_kind,
    c.claim_show_id,
    c.claim_role,
    c.claim_generation_current
  FROM private.entry_results_caller_context() AS c
),
-- MYK9-1369: the shows where the caller has a live, non-withdrawn entry as
-- handler, dog owner or dog co-owner. Depends on caller_context only, and
-- MATERIALIZED guarantees one evaluation per query. Three UNION ALL arms, one
-- per role, so each is an index lookup on the caller's own rows
-- (entries_active_handler_id_idx; dogs_owner_id_idx / dogs_co_owner_id_idx ->
-- entries_active_dog_id_idx) rather than an OR across the join, which would
-- scan every live entry on the platform. The union is the same set the old
-- `handler OR own_dog.owner OR own_dog.co_owner` over entries LEFT JOIN dogs
-- admitted: an entry with no dog row can match only through its handler arm.
exhibitor_shows AS MATERIALIZED (
  SELECT COALESCE(
    (
      SELECT array_agg(DISTINCT own.show_id)
      FROM (
        SELECT own_e.show_id
        FROM public.entries own_e
        WHERE own_e.handler_id = ctx0.person_id
          AND own_e.deleted_at IS NULL
          AND own_e.entry_status NOT IN ('withdrawn', 'scratched')
        UNION ALL
        SELECT own_e.show_id
        FROM public.dogs own_dog
        JOIN public.entries own_e ON own_e.dog_id = own_dog.id
        WHERE own_dog.owner_id = ctx0.person_id
          AND own_e.deleted_at IS NULL
          AND own_e.entry_status NOT IN ('withdrawn', 'scratched')
        UNION ALL
        SELECT own_e.show_id
        FROM public.dogs own_dog
        JOIN public.entries own_e ON own_e.dog_id = own_dog.id
        WHERE own_dog.co_owner_id = ctx0.person_id
          AND own_e.deleted_at IS NULL
          AND own_e.entry_status NOT IN ('withdrawn', 'scratched')
      ) own
    ),
    ARRAY[]::uuid[]
  ) AS show_ids
  FROM caller_context ctx0
)
SELECT
  e.id,
  e.dog_id,
  e.class_id,
  e.show_id,
  e.trial_id,
  e.handler_id,
  e.entry_status,
  CASE WHEN access.can_view_admin THEN e.payment_status END AS payment_status,
  e.handler,
  (CASE WHEN access.can_view_admin THEN e.entry_fee END)::numeric(10,2) AS entry_fee,
  e.submitted_at,
  CASE WHEN access.can_view_admin THEN e.special_requests END AS special_requests,
  e.armband,
  e.run_order,
  e.jump_height,
  e.preferred_judge,
  e.move_up_requested,
  e.is_scored,
  e.is_in_ring,
  CASE WHEN access.can_view_scores OR vis.qualification_visible THEN e.result_status END AS result_status,
  e.ring_entry_time,
  e.ring_exit_time,
  e.scoring_started_at,
  e.scoring_completed_at,
  CASE WHEN access.can_view_scores OR vis.time_visible THEN e.search_time_seconds END AS search_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area1_time_seconds END AS area1_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area2_time_seconds END AS area2_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area3_time_seconds END AS area3_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area4_time_seconds END AS area4_time_seconds,
  CASE WHEN access.can_view_scores THEN e.total_correct_finds END AS total_correct_finds,
  CASE WHEN access.can_view_scores THEN e.total_incorrect_finds END AS total_incorrect_finds,
  CASE WHEN access.can_view_scores OR vis.faults_visible THEN e.total_faults END AS total_faults,
  CASE WHEN access.can_view_scores THEN e.no_finish_count END AS no_finish_count,
  CASE WHEN access.can_view_scores THEN e.area1_correct END AS area1_correct,
  CASE WHEN access.can_view_scores THEN e.area1_incorrect END AS area1_incorrect,
  CASE WHEN access.can_view_scores THEN e.area1_faults END AS area1_faults,
  CASE WHEN access.can_view_scores THEN e.area2_correct END AS area2_correct,
  CASE WHEN access.can_view_scores THEN e.area2_incorrect END AS area2_incorrect,
  CASE WHEN access.can_view_scores THEN e.area2_faults END AS area2_faults,
  CASE WHEN access.can_view_scores THEN e.area3_correct END AS area3_correct,
  CASE WHEN access.can_view_scores THEN e.area3_incorrect END AS area3_incorrect,
  CASE WHEN access.can_view_scores THEN e.area3_faults END AS area3_faults,
  CASE WHEN access.can_view_scores OR vis.time_visible THEN e.total_score END AS total_score,
  CASE WHEN access.can_view_scores THEN e.points_earned END AS points_earned,
  CASE WHEN access.can_view_scores THEN e.points_possible END AS points_possible,
  CASE WHEN access.can_view_scores THEN e.bonus_points END AS bonus_points,
  CASE WHEN access.can_view_scores THEN e.penalty_points END AS penalty_points,
  CASE WHEN access.can_view_scores THEN e.time_over_limit END AS time_over_limit,
  CASE WHEN access.can_view_scores THEN e.time_limit_exceeded_seconds END AS time_limit_exceeded_seconds,
  CASE WHEN access.can_view_scores OR vis.placement_visible THEN e.final_placement END AS final_placement,
  CASE WHEN access.can_view_scores THEN e.judge_notes END AS judge_notes,
  CASE WHEN access.can_view_scores THEN e.judge_signature END AS judge_signature,
  CASE WHEN access.can_view_scores THEN e.judge_signature_timestamp END AS judge_signature_timestamp,
  CASE WHEN access.can_view_scores THEN e.disqualification_reason END AS disqualification_reason,
  CASE WHEN access.can_view_scores THEN e.has_video_review END AS has_video_review,
  CASE WHEN access.can_view_scores THEN e.video_review_notes END AS video_review_notes,
  e.license_key,
  e.local_id,
  e.sync_version,
  e.last_synced_at,
  e.created_at,
  GREATEST(
    e.updated_at,
    c.updated_at,
    sh.updated_at,
    show_vis.updated_at,
    trial_vis.updated_at,
    class_vis.updated_at,
    -- MYK9-969: every input to the privacy mask moves the row (see the
    -- header's input table): tied people's profiles and people rows, the
    -- dog's ownership, and the one-time epoch of this migration.
    consent.profiles_updated_at,
    d.updated_at,
    (SELECT max(epoch.updated_at) FROM private.results_privacy_epoch epoch),
    -- MYK9-1476: the caller's own role set is an input to the mask too
    -- (can_view_scores, steward, club-manager arms read user_roles). A grant,
    -- revoke, deactivation, hard delete or expiry moves every row THIS caller
    -- reads and no other caller's; see private.entry_results_caller_access_epoch().
    (SELECT private.entry_results_caller_access_epoch()),
    -- MYK9-1162: changing the trial's registry flips awaiting_registration_number
    -- for every entry in it, so the trial moves the row for the replication
    -- cursor (updated_at, id). Registration changes do not appear here: a
    -- DELETE cannot be seen by a max(updated_at), so
    -- trg_dog_registrations_touch_entries bumps the dog's entries instead.
    held_trial.updated_at
  ) AS updated_at,
  e.deleted_at,
  CASE WHEN access.can_view_admin THEN e.deleted_by END AS deleted_by,
  e.check_in_status,
  CASE WHEN access.can_view_admin THEN e.payment_method END AS payment_method,
  e.entry_source,
  e.is_day_of_show,
  e.registration_id,
  CASE WHEN access.can_view_admin THEN e.withdrawal_reason END AS withdrawal_reason,
  (CASE WHEN access.can_view_admin THEN e.refund_amount END)::numeric(10,2) AS refund_amount,
  CASE WHEN access.can_view_admin THEN e.refund_notes END AS refund_notes,
  CASE WHEN access.can_view_admin THEN e.refunded_at END AS refunded_at,
  CASE WHEN access.can_view_admin THEN e.stripe_payment_intent_id END AS stripe_payment_intent_id,
  CASE WHEN access.can_view_admin THEN e.comped END AS comped,
  CASE WHEN access.can_view_admin THEN e.comped_reason END AS comped_reason,
  (CASE WHEN access.can_view_admin THEN e.discount_amount END)::numeric(10,2) AS discount_amount,
  CASE WHEN access.can_view_admin THEN e.confirmation_email_sent_at END AS confirmation_email_sent_at,
  CASE WHEN access.can_view_admin THEN e.confirmation_email_message_id END AS confirmation_email_message_id,
  CASE WHEN access.can_view_admin THEN e.confirmation_email_status END AS confirmation_email_status,
  e.version,
  CASE
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'qualified'  THEN 'Q'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'nq'         THEN 'NQ'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'absent'     THEN 'ABS'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'excused'    THEN 'EX'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'disqualified' THEN 'DQ'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'withdrawn'  THEN 'WD'
    ELSE NULL
  END AS result_text,
  d.name AS dog_name,
  d.call_name AS dog_call_name,
  d.breed AS dog_breed,
  d.image_url AS dog_image_url,
  c.name AS class_name,
  c.level AS class_level,
  c.element AS class_element,
  c.results_released_at AS class_results_released_at,
  sh.name AS show_name,
  sh.start_date AS show_start_date,
  sh.organization AS show_organization,
  access.is_own_entry AS is_own_entry,
  -- Secretary payment bookkeeping. Masked by `can_view_admin` exactly like the
  -- other payment columns above; appended at the END of the select list because
  -- CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.payment_reference END AS payment_reference,
  CASE WHEN access.can_view_admin THEN e.payment_received_on END AS payment_received_on,
  CASE WHEN access.can_view_admin THEN e.payment_notes END AS payment_notes,
  -- MYK9-632: the ENUMERATED withdrawal reason, beside the free-text
  -- `withdrawal_reason` above and masked by the same `can_view_admin` (a show
  -- manager, or the entry's own exhibitor). Appended at the END of the select
  -- list because CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.withdrawal_reason_code END AS withdrawal_reason_code,
  -- MYK9-639: the supersession link. Structural, not financial, so it is NOT
  -- masked by can_view_admin -- it is the same kind of fact as e.class_id, and
  -- anyone this view already admits to the row may know which entry this one
  -- replaced. Appended at the END of the select list because CREATE OR REPLACE
  -- VIEW may only add columns there.
  e.moved_from_entry_id,
  -- MYK9-659: the ORDER's human reference. `enrollments.confirmation_number`
  -- is NOT NULL and defaulted from generate_confirmation_number(), and
  -- submit_show_entries always writes entries.registration_id, so every
  -- order the app creates has one. It reached the client only through the
  -- PostgREST `registration:registration_id(...)` embed, which the offline
  -- replica path cannot make -- so the same order printed `Confirmation #:
  -- MK9-000146` online and a raw enrollment UUID offline.
  --
  -- NOT the sibling of `payment_reference` above. That is an `entries` column,
  -- also reachable under `entries` RLS; this is a CROSS-TABLE column from
  -- `public.enrollments`, reached by an owner-run LEFT JOIN that evaluates no
  -- `enrollments` policy, so `access.can_view_admin` is its ONLY guard -- and
  -- a different predicate from `enrollments_select`, which matches the
  -- enrollment's own handler_id. Deliberate: the order reference belongs to
  -- whoever the ENTRY belongs to, so the entry's handler or the dog's owner
  -- sees the reference of the order their entry is on, even when another
  -- person placed it. Both client read paths apply that one rule.
  --
  -- Appended at the END of the select list because CREATE OR REPLACE VIEW may
  -- only add columns there.
  CASE WHEN access.can_view_admin THEN en.confirmation_number END AS registration_confirmation_number,
  -- MYK9-969: TRUE when this row's results are private and the caller is
  -- neither show staff nor a person tied to the entry, so every result column
  -- above arrived NULL for that reason (not because results are unreleased).
  -- Appended at the END: CREATE OR REPLACE VIEW may only add columns there.
  privacy.masked AS results_private,
  -- MYK9-1162: TRUE when this live entry's dog has no registration number for
  -- the trial's registry (a held entry). Computed here, server-side, by the one
  -- predicate public.entry_awaiting_registration_number() so a ringside device
  -- that cannot read dog_registrations (RLS, passcode sessions) still knows.
  -- Not masked: it names no registration data. Appended at the END because
  -- CREATE OR REPLACE VIEW may only add columns there.
  public.entry_awaiting_registration_number(e.dog_id, e.class_id, e.entry_status, e.deleted_at) AS awaiting_registration_number,
  -- MYK9-1473: the tie marker and the secretary's recorded order, masked
  -- EXACTLY like final_placement (the ranking they explain): visible to the
  -- people who can see scores, and to everyone else only when the placement is
  -- visible to them. Appended at the END because CREATE OR REPLACE VIEW may
  -- only add columns there.
  CASE WHEN access.can_view_scores OR vis.placement_visible THEN e.placement_tie END AS placement_tie,
  CASE WHEN access.can_view_scores OR vis.placement_visible THEN e.placement_tiebreak END AS placement_tiebreak,
  -- MYK9-1637: masked like payment_status and refund_amount. Appended at the END
  -- because CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.card_paid END AS card_paid,
  -- MYK9-1757: WHO flagged a pull ('exhibitor' | 'staff'), stamped by the server and NOT masked
  -- (like check_in_status it names no money or result). Appended at the END because CREATE OR
  -- REPLACE VIEW may only add columns there.
  e.check_in_pulled_by,
  -- MYK9-2068: Nationals' Area 5 time and UKC's element time, gated exactly like
  -- area4_time_seconds above. Appended at the END because CREATE OR REPLACE VIEW
  -- may only add columns there.
  CASE WHEN access.can_view_scores THEN e.area5_time_seconds END AS area5_time_seconds,
  CASE WHEN access.can_view_scores THEN e.element_time_seconds END AS element_time_seconds,
  -- MYK9-2786 (owner decision, 2026-12-05): TRUE once the dog is done in this class:
  -- scored, or a recorded absent / excused / disqualified result: exactly the run order's
  -- ACCOUNTED_RESULT_STATUSES (supabase/functions/_shared/runOrder.ts), so the flag and a visible
  -- result always agree. A recorded Withdrawn result counts too (MYK9-2770). NOT masked:
  -- it says only "done", the same fact the unmasked is_scored already gives for a scored
  -- dog, and never which outcome (result_status and result_text stay masked above). The
  -- exhibitor's screens read it to take a finished dog out of line before results are
  -- released. Appended at the END because CREATE OR REPLACE VIEW may only add columns there.
  private.entry_is_accounted(e.is_scored, e.result_status) AS is_finished
FROM public.entries e
LEFT JOIN public.enrollments en ON en.id = e.registration_id
LEFT JOIN public.dogs d ON d.id = e.dog_id
LEFT JOIN public.classes c ON c.id = e.class_id
LEFT JOIN public.trials held_trial ON held_trial.id = c.trial_id
LEFT JOIN public.shows sh ON sh.id = e.show_id
LEFT JOIN public.show_visibility_settings show_vis ON show_vis.show_id = e.show_id
LEFT JOIN public.trial_visibility_overrides trial_vis ON trial_vis.trial_id = c.trial_id
LEFT JOIN public.class_visibility_overrides class_vis ON class_vis.class_id = e.class_id
CROSS JOIN caller_context ctx
CROSS JOIN exhibitor_shows
LEFT JOIN private.class_result_visibility cvr ON cvr.class_id = e.class_id
-- MYK9-126: `vis` keeps its four column names, so every downstream reference
-- above is byte-identical to 20260902130000. The COALESCE reproduces the
-- function's fail-closed RETURN for an unknown or trial-less class, which a
-- LEFT JOIN would otherwise surface as NULL.
CROSS JOIN LATERAL (
  SELECT
    COALESCE(cvr.placement_visible, false)     AS placement_visible,
    COALESCE(cvr.qualification_visible, false) AS qualification_visible,
    COALESCE(cvr.time_visible, false)          AS time_visible,
    COALESCE(cvr.faults_visible, false)        AS faults_visible
) AS cascade_vis
CROSS JOIN LATERAL (
  SELECT
    (
      sh.id IS NOT NULL
      AND (
        -- MYK9-329: a club-less show is site-admin only. The former arm that
        -- admitted any holder of a manager role when the show had no club handed every
        -- club admin and secretary on the platform can_manage (and therefore
        -- can_view_admin: payment_status, entry_fee, judge_notes, ...) on any
        -- show with no club. MYK9-258 (20260828230000) removed that semantics
        -- from can_manage_show / manageable_show_ids / get_entries_for_export;
        -- this view was re-emitted with the old arm and left behind. Parity
        -- with can_manage_show() is restored here.
        ctx.is_site_admin
        OR sh.club_id = ANY(ctx.managed_club_ids)
        OR e.show_id = ANY(ctx.managed_show_ids)
      )
    ) AS can_manage,
    e.class_id = ANY(ctx.assigned_class_ids) AS is_assigned_judge,
    (
      e.show_id = ANY(ctx.steward_show_ids)
      OR sh.club_id = ANY(ctx.steward_club_ids)
    ) AS is_show_steward,
    (
      ctx.person_id = e.handler_id
      OR EXISTS (
        SELECT 1
        FROM public.dogs owned_dog
        WHERE owned_dog.id = e.dog_id
          AND owned_dog.owner_id = ctx.person_id
      )
    ) AS is_own_entry,
    COALESCE(e.show_id = ANY(exhibitor_shows.show_ids), false) AS is_show_exhibitor,
    (
      ctx.claim_kind = 'ringside_passcode'
      AND ctx.claim_show_id = e.show_id::text
      AND ctx.claim_generation_current
    ) AS claim_show_match,
    ctx.claim_role
) AS flags
CROSS JOIN LATERAL (
  SELECT
    flags.can_manage,
    flags.is_assigned_judge,
    flags.is_show_steward,
    flags.is_own_entry,
    flags.is_show_exhibitor,
    (flags.claim_show_match AND flags.claim_role IN ('judge', 'steward', 'admin')) AS is_ringside_claim,
    (
      flags.can_manage
      OR flags.is_assigned_judge
      OR (flags.claim_show_match AND flags.claim_role IN ('judge', 'admin'))
    ) AS can_view_scores,
    (flags.can_manage OR flags.is_own_entry) AS can_view_admin
) AS access
-- MYK9-969: results privacy. An entry's results are PUBLIC only when the show
-- is not private AND every person tied to the entry (the dog's owner and
-- co-owner, the entry's handler) has opted in on their own account. Most
-- private wins; an entry with no tied person, or a tied person with no
-- account, stays private (nobody opted in).
--
-- The opt-in is read through the person's OWN account: people.auth_user_id ->
-- exhibitor_profiles.auth_user_id (unique on both sides). It is never read via
-- exhibitor_profiles.person_id, which the row's own user may rewrite under the
-- self-only UPDATE policy -- keying on it would let anyone opt a stranger in.
CROSS JOIN LATERAL (
  SELECT
    bool_and(COALESCE(tep.results_public, false)) AS all_opted_in,
    -- people.updated_at too: relinking an account changes WHICH profile
    -- counts, and a deleted profile touches its person (trigger above).
    max(GREATEST(tep.updated_at, tp.updated_at)) AS profiles_updated_at
  FROM unnest(ARRAY[d.owner_id, d.co_owner_id, e.handler_id]) AS tied(person_id)
  LEFT JOIN public.people tp ON tp.id = tied.person_id
  LEFT JOIN public.exhibitor_profiles tep ON tep.auth_user_id = tp.auth_user_id
  WHERE tied.person_id IS NOT NULL
) AS consent
CROSS JOIN LATERAL (
  SELECT
    (
      (COALESCE(show_vis.results_private, false) OR consent.all_opted_in IS NOT TRUE)
      -- COALESCE: the claim arms are NULL (not false) for a caller with no
      -- ringside claim, and a NULL here would leave results_private NULL.
      AND NOT COALESCE(
        -- Show staff see every result: manager, the class's judge, a steward,
        -- and a current ringside judge/steward/admin passcode session.
        access.can_view_scores
        OR access.is_show_steward
        OR access.is_ringside_claim
        -- The people tied to the entry see their own results.
        OR access.is_own_entry
        OR (ctx.person_id IS NOT NULL AND ctx.person_id = d.co_owner_id),
        false
      )
    ) AS masked
) AS privacy
-- The cascade-visible flags, with privacy applied on top. Every result column
-- above reads `vis`, so masking here leaves their expressions byte-identical.
-- can_view_scores already short-circuits those columns for staff.
CROSS JOIN LATERAL (
  SELECT
    cascade_vis.placement_visible     AND NOT privacy.masked AS placement_visible,
    cascade_vis.qualification_visible AND NOT privacy.masked AS qualification_visible,
    cascade_vis.time_visible          AND NOT privacy.masked AS time_visible,
    cascade_vis.faults_visible        AND NOT privacy.masked AS faults_visible
) AS vis
WHERE (e.deleted_at IS NULL OR access.is_own_entry)
  AND (
    access.can_manage
    OR access.is_assigned_judge
    OR access.is_show_steward
    OR access.is_own_entry
    OR access.is_show_exhibitor
    OR access.is_ringside_claim
  );


COMMENT ON VIEW public.view_authenticated_entry_results IS
  'Authenticated entry results. Scored columns stay gated by can_view_scores and '
  'payment columns by can_view_admin, which now also masks the enumerated '
  'withdrawal_reason_code beside the free-text withdrawal_reason (MYK9-632). A '
  'club-less show is manageable by site admins only (MYK9-258 / MYK9-329). Class '
  'result visibility resolves once per class via private.class_result_visibility '
  '(MYK9-126). moved_from_entry_id (MYK9-639) is unmasked: it is structural provenance, like class_id. registration_confirmation_number (MYK9-659) is appended after it and is NOT a sibling of payment_reference: it is a cross-table column from public.enrollments, reached by an owner-run LEFT JOIN that evaluates no enrollments policy, so can_view_admin is its ONLY guard -- a different predicate from enrollments_select, which matches the enrollment''s own handler_id. That is deliberate: the order reference belongs to whoever the ENTRY belongs to, so the entry''s handler or the dog''s owner sees the reference of the order their entry is on, even when another person placed it, and both client read paths apply that one rule. MYK9-969 results privacy: an entry''s results are public only when the show is not private (show_visibility_settings.results_private) and every tied person (dog owner, co-owner, handler) has exhibitor_profiles.results_public; otherwise every result column is NULL for a caller who is neither show staff nor a tied person, and results_private says so. Staff paths (can_view_scores, stewards, ringside staff claims) are unaffected. The view remains security_invoker = false. awaiting_registration_number (MYK9-1162) is appended last: TRUE for a live entry whose dog has no registration number for the trial''s registry, from public.entry_awaiting_registration_number(), and unmasked because it carries no registration data. is_show_exhibitor (MYK9-1369) is computed once per query from a materialized set of the caller''s exhibitor show ids, not once per entry; the access rule is unchanged. placement_tie and placement_tiebreak (MYK9-1473) are appended after it and masked exactly like final_placement (can_view_scores OR placement_visible), so the replica holds the coin-flip state wherever it holds the placement. The caller''s own role set (MYK9-1476) is an input to updated_at via private.entry_results_caller_access_epoch(), so a grant, revoke, deactivation, hard delete or expiry moves every row this caller reads. card_paid (MYK9-1637) is appended after it and masked by can_view_admin like the other payment columns: TRUE when a succeeded Stripe order paid for the entry and Stripe has not refunded it. check_in_pulled_by (MYK9-1757) is appended last and unmasked like check_in_status: who flagged a pull, stamped by the server. area5_time_seconds and element_time_seconds (MYK9-2068) are appended last and masked like area4_time_seconds (can_view_scores). is_finished (MYK9-2786) is appended last and unmasked: TRUE once the dog is scored or has a recorded absent, excused, disqualified or withdrawn result. It says only that the dog is done, like is_scored, never which outcome.';

CREATE OR REPLACE VIEW public.view_authenticated_entry_results_replication
  WITH (security_invoker = false)
AS
SELECT
  entries.id,
  entries.dog_id,
  entries.class_id,
  entries.show_id,
  entries.trial_id,
  entries.handler_id,
  entries.entry_status,
  entries.payment_status,
  entries.handler,
  entries.entry_fee,
  entries.submitted_at,
  entries.special_requests,
  entries.armband,
  entries.run_order,
  entries.jump_height,
  entries.preferred_judge,
  entries.move_up_requested,
  entries.is_scored,
  entries.is_in_ring,
  entries.result_status,
  entries.ring_entry_time,
  entries.ring_exit_time,
  entries.scoring_started_at,
  entries.scoring_completed_at,
  entries.search_time_seconds,
  entries.area1_time_seconds,
  entries.area2_time_seconds,
  entries.area3_time_seconds,
  entries.area4_time_seconds,
  entries.total_correct_finds,
  entries.total_incorrect_finds,
  entries.total_faults,
  entries.no_finish_count,
  entries.area1_correct,
  entries.area1_incorrect,
  entries.area1_faults,
  entries.area2_correct,
  entries.area2_incorrect,
  entries.area2_faults,
  entries.area3_correct,
  entries.area3_incorrect,
  entries.area3_faults,
  entries.total_score,
  entries.points_earned,
  entries.points_possible,
  entries.bonus_points,
  entries.penalty_points,
  entries.time_over_limit,
  entries.time_limit_exceeded_seconds,
  entries.final_placement,
  entries.judge_notes,
  entries.judge_signature,
  entries.judge_signature_timestamp,
  entries.disqualification_reason,
  entries.has_video_review,
  entries.video_review_notes,
  entries.license_key,
  entries.local_id,
  entries.sync_version,
  entries.last_synced_at,
  entries.created_at,
  entries.updated_at,
  entries.deleted_at,
  entries.deleted_by,
  entries.check_in_status,
  entries.payment_method,
  entries.entry_source,
  entries.is_day_of_show,
  entries.registration_id,
  entries.withdrawal_reason,
  entries.refund_amount,
  entries.refund_notes,
  entries.refunded_at,
  entries.stripe_payment_intent_id,
  entries.comped,
  entries.comped_reason,
  entries.discount_amount,
  entries.confirmation_email_sent_at,
  entries.confirmation_email_message_id,
  entries.confirmation_email_status,
  entries.version,
  entries.result_text,
  entries.dog_name,
  entries.dog_call_name,
  entries.dog_breed,
  entries.dog_image_url,
  entries.class_name,
  entries.class_level,
  entries.class_element,
  entries.class_results_released_at,
  entries.show_name,
  entries.show_start_date,
  entries.show_organization,
  entries.is_own_entry,
  entries.payment_reference,
  entries.payment_received_on,
  entries.payment_notes,
  shows.deleted_at AS show_deleted_at,
  shows.name AS source_show_name,
  shows.start_date AS source_show_start_date,
  shows.end_date AS source_show_end_date,
  -- Appended last: CREATE OR REPLACE VIEW may only add columns at the end, and
  -- the four `shows` columns above already hold ordinals 99-102.
  entries.withdrawal_reason_code,
  -- MYK9-639, appended last for the same CREATE OR REPLACE reason.
  entries.moved_from_entry_id,
  -- MYK9-659, appended last for the same CREATE OR REPLACE reason. Already
  -- masked by the inner view; the wrapper only carries it.
  entries.registration_confirmation_number,
  -- MYK9-969, appended last for the same CREATE OR REPLACE reason. Computed by
  -- the inner view; the wrapper only carries it.
  entries.results_private,
  -- MYK9-1162, appended last for the same CREATE OR REPLACE reason. Computed by
  -- the inner view; the wrapper only carries it.
  entries.awaiting_registration_number,
  -- MYK9-1473, appended last for the same CREATE OR REPLACE reason. Already
  -- masked like final_placement by the inner view; the wrapper only carries it.
  entries.placement_tie,
  entries.placement_tiebreak,
  entries.card_paid,
  -- MYK9-1757, appended last for the same CREATE OR REPLACE reason. Stamped by the server
  -- and carried by the inner view; the wrapper only carries it.
  entries.check_in_pulled_by,
  -- MYK9-2068, appended last for the same CREATE OR REPLACE reason. Masked by the
  -- inner view like area4_time_seconds; the wrapper only carries them.
  entries.area5_time_seconds,
  entries.element_time_seconds,
  -- MYK9-2786, appended last for the same CREATE OR REPLACE reason. Computed by the
  -- inner view; the wrapper only carries it.
  entries.is_finished
FROM public.view_authenticated_entry_results AS entries
LEFT JOIN public.shows AS shows ON shows.id = entries.show_id;

-- Every replica already holds rows synced before this column existed, and the bulk sync is
-- incremental on (updated_at, id), so those rows would never pick up is_finished. The MYK9-969
-- epoch is a GREATEST input of updated_at on both views; stamping it lifts every row past every
-- saved cursor once, as 20261014214300 (awaiting_registration_number) did.
UPDATE private.results_privacy_epoch SET updated_at = now();

NOTIFY pgrst, 'reload schema';

COMMIT;
