-- Walkthrough clip 3 (show-day check-in through results): starts the club demo show's
-- Exterior Excellent class over: nobody checked in, nothing scored, the class not started. The runner passes the
-- class id (the club demo show is dated per seed day) as psql variable class_id.
-- Idempotent. Throwaway databases only (the runner refuses any non-local database URL).
BEGIN;
SET LOCAL session_replication_role = replica;
UPDATE public.entries
SET check_in_status = 'no-status', is_scored = false, result_status = 'pending',
    search_time_seconds = 0, total_faults = 0, scoring_started_at = NULL,
    scoring_completed_at = NULL, final_placement = NULL, entry_status = 'confirmed'
WHERE class_id = :'class_id'::uuid;
UPDATE public.classes
SET status = 'upcoming', status_source = 'derived', actual_start_time = NULL,
    actual_end_time = NULL, is_scoring_finalized = false, scored_count = 0,
    is_results_reviewed = false, results_released_at = NULL, judge_signed_off_at = NULL,
    judge_signed_off_by = NULL
WHERE id = :'class_id'::uuid;
COMMIT;
