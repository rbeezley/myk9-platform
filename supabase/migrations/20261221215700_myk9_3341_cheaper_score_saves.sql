-- =============================================================================
-- MYK9-3341: make each score save cheaper
-- =============================================================================
-- Three BEFORE UPDATE triggers on public.entries ran on every row update and
-- then decided they had nothing to do. Each gets a WHEN clause listing the
-- columns its function compares, so an unrelated update (run_order,
-- final_placement, email stamps) never calls it:
--
--   trg_entries_block_score_when_awaiting_registration  (the 32 result columns)
--   trg_02_entries_refuse_cancelled_class_writes        (the same, plus
--                                                        check_in_status, is_in_ring)
--   trg_restrict_entry_refund_decision_columns          (entry_status and the
--                                                        four decision columns)
--
-- WHEN, not UPDATE OF: UPDATE OF looks only at the statement's SET list, so a
-- value changed by an earlier BEFORE trigger would slip past. WHEN compares the
-- row as this trigger would receive it, which is what the functions compare.
-- A column added to one of those functions must be added to its WHEN list;
-- supabase/tests/myk9_3341_entry_trigger_guards_test.sql fails if they differ.
-- No function body of a guard changes.
--
-- refresh_class_scoring_state reads the class's entries once instead of twice,
-- and it and private.class_progress_for_classes state the accounted rule
-- inline instead of calling private.entry_is_accounted once per row (the
-- MYK9-3260 pattern). Otherwise the bodies are verbatim from
-- 20261205222700 and 20261218154300. ACLs are unchanged and restated.
-- =============================================================================

begin;

DROP TRIGGER IF EXISTS trg_entries_block_score_when_awaiting_registration ON public.entries;
CREATE TRIGGER trg_entries_block_score_when_awaiting_registration
  BEFORE UPDATE ON public.entries
  FOR EACH ROW
  WHEN (ROW(
    OLD.is_scored, OLD.result_status, OLD.search_time_seconds, OLD.area1_time_seconds,
    OLD.area2_time_seconds, OLD.area3_time_seconds, OLD.area4_time_seconds,
    OLD.area5_time_seconds, OLD.element_time_seconds, OLD.total_correct_finds,
    OLD.total_incorrect_finds, OLD.total_faults, OLD.no_finish_count, OLD.area1_correct,
    OLD.area1_incorrect, OLD.area1_faults, OLD.area2_correct, OLD.area2_incorrect,
    OLD.area2_faults, OLD.area3_correct, OLD.area3_incorrect, OLD.area3_faults,
    OLD.total_score, OLD.points_earned, OLD.points_possible, OLD.bonus_points,
    OLD.penalty_points, OLD.time_over_limit, OLD.time_limit_exceeded_seconds,
    OLD.disqualification_reason, OLD.scoring_started_at, OLD.scoring_completed_at
  ) IS DISTINCT FROM ROW(
    NEW.is_scored, NEW.result_status, NEW.search_time_seconds, NEW.area1_time_seconds,
    NEW.area2_time_seconds, NEW.area3_time_seconds, NEW.area4_time_seconds,
    NEW.area5_time_seconds, NEW.element_time_seconds, NEW.total_correct_finds,
    NEW.total_incorrect_finds, NEW.total_faults, NEW.no_finish_count, NEW.area1_correct,
    NEW.area1_incorrect, NEW.area1_faults, NEW.area2_correct, NEW.area2_incorrect,
    NEW.area2_faults, NEW.area3_correct, NEW.area3_incorrect, NEW.area3_faults,
    NEW.total_score, NEW.points_earned, NEW.points_possible, NEW.bonus_points,
    NEW.penalty_points, NEW.time_over_limit, NEW.time_limit_exceeded_seconds,
    NEW.disqualification_reason, NEW.scoring_started_at, NEW.scoring_completed_at
  ))
  EXECUTE FUNCTION public.entries_block_score_when_awaiting_registration();

DROP TRIGGER IF EXISTS trg_02_entries_refuse_cancelled_class_writes ON public.entries;
CREATE TRIGGER trg_02_entries_refuse_cancelled_class_writes
  BEFORE UPDATE ON public.entries
  FOR EACH ROW
  WHEN (ROW(
    OLD.is_scored, OLD.result_status, OLD.search_time_seconds, OLD.area1_time_seconds,
    OLD.area2_time_seconds, OLD.area3_time_seconds, OLD.area4_time_seconds,
    OLD.area5_time_seconds, OLD.element_time_seconds, OLD.total_correct_finds,
    OLD.total_incorrect_finds, OLD.total_faults, OLD.no_finish_count, OLD.area1_correct,
    OLD.area1_incorrect, OLD.area1_faults, OLD.area2_correct, OLD.area2_incorrect,
    OLD.area2_faults, OLD.area3_correct, OLD.area3_incorrect, OLD.area3_faults,
    OLD.total_score, OLD.points_earned, OLD.points_possible, OLD.bonus_points,
    OLD.penalty_points, OLD.time_over_limit, OLD.time_limit_exceeded_seconds,
    OLD.disqualification_reason, OLD.scoring_started_at, OLD.scoring_completed_at,
    OLD.check_in_status, OLD.is_in_ring
  ) IS DISTINCT FROM ROW(
    NEW.is_scored, NEW.result_status, NEW.search_time_seconds, NEW.area1_time_seconds,
    NEW.area2_time_seconds, NEW.area3_time_seconds, NEW.area4_time_seconds,
    NEW.area5_time_seconds, NEW.element_time_seconds, NEW.total_correct_finds,
    NEW.total_incorrect_finds, NEW.total_faults, NEW.no_finish_count, NEW.area1_correct,
    NEW.area1_incorrect, NEW.area1_faults, NEW.area2_correct, NEW.area2_incorrect,
    NEW.area2_faults, NEW.area3_correct, NEW.area3_incorrect, NEW.area3_faults,
    NEW.total_score, NEW.points_earned, NEW.points_possible, NEW.bonus_points,
    NEW.penalty_points, NEW.time_over_limit, NEW.time_limit_exceeded_seconds,
    NEW.disqualification_reason, NEW.scoring_started_at, NEW.scoring_completed_at,
    NEW.check_in_status, NEW.is_in_ring
  ))
  EXECUTE FUNCTION private.entries_refuse_cancelled_class_writes();

DROP TRIGGER IF EXISTS trg_restrict_entry_refund_decision_columns ON public.entries;
CREATE TRIGGER trg_restrict_entry_refund_decision_columns
  BEFORE UPDATE ON public.entries
  FOR EACH ROW
  WHEN (ROW(
    OLD.entry_status, OLD.refund_decision, OLD.refund_decided_at, OLD.refund_decided_by,
    OLD.refund_decision_reason
  ) IS DISTINCT FROM ROW(
    NEW.entry_status, NEW.refund_decision, NEW.refund_decided_at, NEW.refund_decided_by,
    NEW.refund_decision_reason
  ))
  EXECUTE FUNCTION public.restrict_entry_refund_decision_columns();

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

  -- MYK9-3341: one pass over the class's entries. The accounted test is the
  -- body of private.entry_is_accounted written inline: that function carries a
  -- SET clause, so Postgres would call it once per row instead of inlining it.
  -- Activity times are when the class actually ran; LEAST ignores NULLs, so
  -- either recorded moment of a dog counts toward the start.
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
        AND (coalesce(is_scored, false)
             OR lower(btrim(coalesce(result_status, '')))
                IN ('absent', 'excused', 'disqualified', 'withdrawn'))
    )::integer,
    COUNT(*) FILTER (WHERE is_scored = true)::integer,
    MIN(LEAST(ring_entry_time, scoring_completed_at)),
    MAX(scoring_completed_at) FILTER (WHERE is_scored = true)
  INTO v_expected_count, v_accounted_count, v_scored_count, v_first_activity, v_last_scored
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

create or replace function private.class_progress_for_classes(p_class_ids uuid[])
returns table (class_id uuid, finished integer, total integer, claim_state text)
language plpgsql
stable
security definer
set search_path = ''
as $func$
#variable_conflict use_column
begin
  return query
  select c.id as class_id,
         coalesce(n.finished, 0)::integer as finished,
         coalesce(n.total, 0)::integer as total,
         -- the claim rule of entry_queue_places_for_classes, judged for the class
         case
           when coalesce(c.scores_on_paper, not s.uses_device_scoring, false) then 'paper'
           when c.status = 'in_progress'
                and c.ring_phase is distinct from 'break'
                and c.ring_phase is distinct from 'briefing'
                and greatest(ra.last_activity_at, c.actual_start_time)
                    < now() - private.ring_claim_stale_after() then 'stale'
           else 'live'
         end as claim_state
    from public.classes c
    left join public.trials t on t.id = c.trial_id
    left join public.shows s on s.id = t.show_id
    left join private.class_ring_activity ra on ra.class_id = c.id
    left join lateral (
      select count(*) as total,
             -- private.entry_is_accounted() inline (MYK9-3341), as above
             count(*) filter (
               where coalesce(e.is_scored, false)
                  or lower(btrim(coalesce(e.result_status, '')))
                     in ('absent', 'excused', 'disqualified', 'withdrawn')
             ) as finished
        from public.entries e
       where e.class_id = c.id
         and e.deleted_at is null
         and coalesce(e.entry_status, '') not in
             ('scratched', 'withdrawn', 'moved', 'not_accepted', 'absent')
         and e.check_in_status is distinct from 'pulled'
    ) n on true
   where c.id = any (p_class_ids)
     and c.deleted_at is null;
end;
$func$;

revoke all on function private.class_progress_for_classes(uuid[]) from public, anon, authenticated;

commit;
