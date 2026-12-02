-- MYK9-2709: posting results, one rule for every show.
--
-- The owner's rule (2026-12-02, decisions quoted on MYK9-2693 and MYK9-2709):
-- exhibitors see nothing of a class's results (Q/NQ, time, faults, placement)
-- until the secretary posts the class (classes.results_released_at). It follows
-- the paper: the secretary tapes the results sheet to the wall when the class
-- is done. Clubs asked for it because a search time shown mid-class tells a
-- handler who has not run yet how many hides there are.
--
-- Before this migration a show chose one of three presets (Immediately, After
-- Class, After Review) with trial and class overrides. On production 12 shows
-- had a row, all 'open' (Immediately), and 52 had none, which the resolver
-- also treated as Immediately. So rewriting rows alone would not close it.
--
-- The rule therefore lives in the two resolvers, not in the rows:
--   * private.class_result_visibility (read by view_authenticated_entry_results)
--   * public.resolve_class_result_visibility (read by the "Results Posted" push,
--     private.class_results_push_due, MYK9-737)
-- Both now say: every field is visible exactly when the class is posted. They
-- keep their names, signatures and columns, so no view or caller changes, and
-- myk9_126_class_result_visibility_parity_test still holds (they agree).
-- Staff still see everything: view_authenticated_entry_results ORs
-- can_view_scores ahead of these flags. Privacy (MYK9-969) is untouched: it is
-- applied after these flags.
--
-- The settings rows are rewritten to say the same thing, so nothing that still
-- reads them (the app's cascade, a support query) tells a different story. The
-- preset tables, helpers and write paths are left in place until after launch
-- (non-goal of MYK9-2709). The override tables keep self_checkin_enabled; only
-- their result-timing columns are cleared.
--
-- anon gets SELECT on classes.judge_signed_off_at: a posted result reads
-- "preliminary" until the judge's end-of-day initials are recorded, and the
-- signed-out class page needs the timestamp to say so. MYK9-1030 kept it from
-- anon only because no anon reader selected it. judge_signed_off_by (who
-- recorded it) stays staff-only.

-- 1. The set-based resolver (one row per class, same five columns). Owner-run
--    as before (it had no reloptions, so security_invoker was already false):
--    it sits in private and is read only by the owner-run result views.
CREATE OR REPLACE VIEW private.class_result_visibility WITH (security_invoker = false) AS
SELECT
  c.id AS class_id,
  (c.results_released_at IS NOT NULL) AS placement_visible,
  (c.results_released_at IS NOT NULL) AS qualification_visible,
  (c.results_released_at IS NOT NULL) AS time_visible,
  (c.results_released_at IS NOT NULL) AS faults_visible
FROM public.classes c
JOIN public.trials t ON t.id = c.trial_id;

COMMENT ON VIEW private.class_result_visibility IS
  'MYK9-2709: one rule for every show. Every result field of a class is visible '
  'to non-staff exactly when the class is posted (results_released_at is set). '
  'Set-based twin of public.resolve_class_result_visibility; '
  'myk9_126_class_result_visibility_parity_test asserts they agree.';

-- 2. The per-class resolver, same signature and security.
CREATE OR REPLACE FUNCTION public.resolve_class_result_visibility(p_class_id uuid)
RETURNS TABLE(
  placement_visible boolean,
  qualification_visible boolean,
  time_visible boolean,
  faults_visible boolean
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_posted boolean;
BEGIN
  SELECT c.results_released_at IS NOT NULL
    INTO v_posted
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = p_class_id;

  IF NOT FOUND THEN
    -- Unknown class: hide everything (fail closed).
    RETURN QUERY SELECT false, false, false, false;
    RETURN;
  END IF;

  RETURN QUERY SELECT v_posted, v_posted, v_posted, v_posted;
END;
$function$;

COMMENT ON FUNCTION public.resolve_class_result_visibility(uuid) IS
  'MYK9-2709: one rule for every show. Every result field is visible to '
  'non-staff exactly when the class is posted (results_released_at is set); '
  'show settings and trial/class overrides no longer change it. Unknown class: '
  'all false.';

-- Grants restated unchanged (CREATE OR REPLACE keeps them): anon and
-- authenticated execute it, as since 20260712150000 (the public results
-- helper keeps anon EXECUTE).
REVOKE ALL ON FUNCTION public.resolve_class_result_visibility(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_class_result_visibility(uuid) TO anon, authenticated;

-- 3. The rows say the same thing.
UPDATE public.show_visibility_settings
SET preset = 'review',
    placement_timing = 'manual_release',
    qualification_timing = 'manual_release',
    time_timing = 'manual_release',
    faults_timing = 'manual_release'
WHERE preset IS DISTINCT FROM 'review'
   OR placement_timing IS DISTINCT FROM 'manual_release'
   OR qualification_timing IS DISTINCT FROM 'manual_release'
   OR time_timing IS DISTINCT FROM 'manual_release'
   OR faults_timing IS DISTINCT FROM 'manual_release';

UPDATE public.trial_visibility_overrides
SET preset = NULL,
    placement_timing = NULL,
    qualification_timing = NULL,
    time_timing = NULL,
    faults_timing = NULL
WHERE preset IS NOT NULL
   OR placement_timing IS NOT NULL
   OR qualification_timing IS NOT NULL
   OR time_timing IS NOT NULL
   OR faults_timing IS NOT NULL;

UPDATE public.class_visibility_overrides
SET preset = NULL,
    placement_timing = NULL,
    qualification_timing = NULL,
    time_timing = NULL,
    faults_timing = NULL
WHERE preset IS NOT NULL
   OR placement_timing IS NOT NULL
   OR qualification_timing IS NOT NULL
   OR time_timing IS NOT NULL
   OR faults_timing IS NOT NULL;

-- 3b. Lift every result row past every saved replication cursor. The result
--     views take updated_at from GREATEST(entry, class, settings rows, the
--     MYK9-969 privacy epoch, ...), not from the visibility flags. Without this,
--     a device that synced a scored, unposted class before this migration
--     (when the class showed results as they were scored) would keep the
--     unmasked rows: the 52 shows with no settings row and the override
--     updates above move no updated_at at all. Same mechanism as
--     20261014214300.
UPDATE private.results_privacy_epoch SET updated_at = now();

-- 4. A row created later (the self check-in or privacy switch upserts only its
--    own column) starts out saying the same thing.
ALTER TABLE public.show_visibility_settings
  ALTER COLUMN preset SET DEFAULT 'review',
  ALTER COLUMN placement_timing SET DEFAULT 'manual_release',
  ALTER COLUMN qualification_timing SET DEFAULT 'manual_release',
  ALTER COLUMN time_timing SET DEFAULT 'manual_release',
  ALTER COLUMN faults_timing SET DEFAULT 'manual_release';

-- 5. authenticated's decision, stated: the 20261117083700 list unchanged (it
--    already holds judge_signed_off_at and judge_signed_off_by).
GRANT SELECT (
  id, trial_id, name, description, level, element, section, competition_type,
  entry_fee, max_entries, allow_waitlist, max_dogs_per_handler,
  breed_restrictions, jump_heights, age_min, age_max, height_min, height_max,
  handler_age_min, handler_age_max, start_time, estimated_duration,
  actual_start_time, actual_end_time, status, time_limit_seconds, num_areas,
  has_blank, max_faults, qualifying_threshold, is_scoring_finalized,
  results_released_at, dogs_ahead_notification_count, total_entries_count,
  checked_in_count, scored_count, created_at, updated_at, deleted_at,
  deleted_by, class_number, timer_mode, hides_known, distraction_count,
  is_results_reviewed, time_limit_area2_seconds,
  time_limit_area3_seconds, display_order, results_released_by, version,
  status_source, reopened_after_closeout_at, revised_expected_start,
  judge_signed_off_at, judge_signed_off_by, results_verified_at,
  results_verified_by, ring_phase, ring_phase_time, status_before_close,
  scores_on_paper, time_limit_set_at
) ON public.classes TO authenticated;

-- 6. The signed-out class page can tell preliminary from final. anon's whole
--    allowlist is restated, as every change to it is (the latest restatement
--    is the list reads.anonColumns.test.ts holds CLASS_COLUMNS to): the
--    20261117083700 list unchanged, plus judge_signed_off_at.
GRANT SELECT (
  id, trial_id, name, description, level, element, section, competition_type,
  entry_fee, max_entries, allow_waitlist, max_dogs_per_handler,
  breed_restrictions, jump_heights, age_min, age_max, height_min, height_max,
  handler_age_min, handler_age_max, start_time, estimated_duration,
  actual_start_time, actual_end_time, status, time_limit_seconds, num_areas,
  max_faults, qualifying_threshold, is_scoring_finalized, results_released_at,
  dogs_ahead_notification_count, total_entries_count, checked_in_count,
  scored_count, created_at, updated_at, deleted_at, deleted_by, class_number,
  timer_mode, distraction_count, is_results_reviewed,
  time_limit_area2_seconds, time_limit_area3_seconds, display_order,
  results_released_by, version, status_source, reopened_after_closeout_at,
  revised_expected_start, judge_signed_off_at
) ON public.classes TO anon;
