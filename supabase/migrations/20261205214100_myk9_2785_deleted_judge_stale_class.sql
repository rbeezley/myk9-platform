-- MYK9-2785: a judge whose person record is soft-deleted can no longer act as that judge from
-- their own account.
--
-- soft_delete_person deactivates the person's user_roles but keeps their judge_assignments and
-- their people.auth_user_id link. The passcode path already refuses a deleted judge
-- (_ringside_judge_in_scope checks people.deleted_at); the account path did not:
--   * ringside_complete_stale_class kept its own copy of the assigned-judge lookup, with no
--     deleted_at check, so a deleted judge could mark a class's remaining dogs absent.
--   * private.can_judge_score_show, the one judge predicate (owner decision 2026-12-04, PR #4787)
--     that ringside_update_entry and report_show_day_problem call, had the same gap, so a deleted
--     judge could also score and report.
--
-- What changes:
--   1. private.can_judge_score_show resolves the caller to a LIVE person only
--      (people.deleted_at IS NULL). Body otherwise copied verbatim from
--      20261204043900_myk9_2402_report_show_day_problem.sql, the newest definition.
--   2. ringside_complete_stale_class drops its hand-copied lookup and calls
--      private.can_judge_score_show(show, class), as ringside_update_entry does. Body otherwise
--      copied verbatim from 20261113224300_myk9_1950_per_judge_passcodes.sql, the newest
--      definition.
--
-- Not changed: the secretary tier stays is_trial_secretary(club). The issue's other finding
-- (a show-pinned secretary is refused) is the rule by owner decision R3-b (2026-12-01,
-- docs/plan-one-rule-one-place.md): a secretary pinned to one show does not count, and
-- is_show_secretary(show) refuses one too (it requires user_roles.show_id IS NULL).
--
-- Who loses access: only accounts whose person record is soft-deleted.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. The one judge predicate, now for live people only.
CREATE OR REPLACE FUNCTION private.can_judge_score_show(
  p_show_id uuid,
  p_class_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_person_id uuid;
BEGIN
  SELECT p.id INTO v_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
     AND p.deleted_at IS NULL
   LIMIT 1;

  IF v_person_id IS NULL THEN
    RETURN false;
  END IF;

  IF p_class_id IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
        FROM public.judge_assignments ja
       WHERE ja.person_id = v_person_id
         AND ja.class_id = p_class_id
         AND ja.status IN ('confirmed', 'invited')
    );
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public.judge_assignments ja
      LEFT JOIN public.classes c ON c.id = ja.class_id
      LEFT JOIN public.trials t ON t.id = coalesce(c.trial_id, ja.trial_id)
     WHERE ja.person_id = v_person_id
       AND ja.status IN ('confirmed', 'invited')
       AND (t.show_id = p_show_id AND c.id IS NOT NULL OR ja.show_id = p_show_id)
       AND (ja.class_id IS NULL OR c.deleted_at IS NULL)
       AND (t.id IS NULL OR t.deleted_at IS NULL)
  );
END;
$$;

REVOKE ALL ON FUNCTION private.can_judge_score_show(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_judge_score_show(uuid, uuid) TO authenticated;

-- 2. ringside_complete_stale_class: the account-path judge test is the shared predicate.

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
      AND e.is_scored IS NOT TRUE
      AND coalesce(e.result_status, '') NOT IN ('absent', 'excused', 'disqualified')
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
         AND e.is_scored IS NOT TRUE
         AND coalesce(e.result_status, '') NOT IN ('absent', 'excused', 'disqualified')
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

COMMIT;
