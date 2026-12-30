-- MYK9-3769: the class's own judging time per dog.
--
-- The judge reports estimate a class as entries x seconds per dog. classes.estimated_duration
-- cannot hold that figure: it is the whole class in minutes, and the calendar feed uses it as the
-- event's length. So the per-dog time gets its own column, in seconds. Null means "no time of its
-- own" (AKC Scent Work then uses AKC's figure for the level).
--
-- Ordinary schedule information, readable by everyone like estimated_duration; it is not a
-- secret. anon reads it too so every class reader, signed in or not, asks for one column set:
-- a saved time cannot go missing because a reader guessed wrong about the session. Both
-- allowlists are restated whole, as every change is: the 20261220215700 lists plus the column.

ALTER TABLE public.classes
  ADD COLUMN judging_seconds_per_dog integer
  CONSTRAINT classes_judging_seconds_per_dog_range
    CHECK (judging_seconds_per_dog IS NULL OR judging_seconds_per_dog BETWEEN 1 AND 900);

COMMENT ON COLUMN public.classes.judging_seconds_per_dog IS
  'Seconds of judging one dog takes, as the secretary typed it. Null = none typed. MYK9-3769.';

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
  scores_on_paper, time_limit_set_at, ring,
  judging_seconds_per_dog
) ON public.classes TO authenticated;

-- anon's list, the same way.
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
  revised_expected_start, judge_signed_off_at, ring,
  judging_seconds_per_dog
) ON public.classes TO anon;

-- The cold-device class bundle returns exactly the authenticated class select
-- (classBundleColumns.test.ts). Copied from the latest definition,
-- 20261223041500_myk9_3336_class_bundle_single_pass.sql, with only the new column added.
CREATE OR REPLACE FUNCTION public.replication_class_bundle(
  p_mode text,
  p_excluded_show_ids uuid[] DEFAULT '{}',
  p_excluded_trial_ids uuid[] DEFAULT '{}',
  p_max_rows integer DEFAULT 2000
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_shows uuid[] := COALESCE(p_excluded_show_ids, '{}');
  v_trials_out uuid[] := COALESCE(p_excluded_trial_ids, '{}');
  v_max integer := LEAST(GREATEST(COALESCE(p_max_rows, 2000), 1), 5000);
  v_trial_count bigint;
  v_class_count bigint;
  v_trials jsonb;
  v_trial_lookups jsonb;
  v_classes jsonb;
  v_class_ids uuid[];
  v_trial_ids uuid[];
  v_show_ids uuid[];
  v_orgs text[];
  v_judges jsonb := '[]'::jsonb;
  v_hide_counts jsonb := '[]'::jsonb;
  v_batch uuid[];
  v_i integer;
BEGIN
  IF p_mode = 'counts' THEN
    SELECT count(*) INTO v_trial_count FROM public.trials t
     WHERE t.deleted_at IS NULL
       AND (cardinality(v_shows) = 0 OR NOT (t.show_id = ANY (v_shows)));
    SELECT count(*) INTO v_class_count FROM public.classes c
     WHERE cardinality(v_trials_out) = 0 OR NOT (c.trial_id = ANY (v_trials_out));
    RETURN jsonb_build_object('bundle_version', 1, 'counts',
      jsonb_build_object('trials', v_trial_count, 'classes', v_class_count));
  END IF;

  IF p_mode IS DISTINCT FROM 'rows' THEN
    RAISE EXCEPTION 'replication_class_bundle: unknown mode %', p_mode USING ERRCODE = '22023';
  END IF;

  -- One pass over classes and one over judge_assignments. p_max_rows + 1 rows are enough to
  -- know the cap is passed.
  WITH cls AS MATERIALIZED (
    SELECT
        c.id, c.trial_id, c.name, c.description, c.level, c.element, c.section,
        c.competition_type, c.entry_fee, c.max_entries, c.allow_waitlist, c.max_dogs_per_handler,
        c.breed_restrictions, c.jump_heights, c.age_min, c.age_max, c.height_min, c.height_max,
        c.handler_age_min, c.handler_age_max, c.start_time, c.estimated_duration,
        c.actual_start_time, c.actual_end_time, c.status, c.time_limit_seconds, c.num_areas,
        c.max_faults, c.qualifying_threshold, c.is_scoring_finalized, c.results_released_at,
        c.dogs_ahead_notification_count, c.total_entries_count, c.checked_in_count,
        c.scored_count, c.created_at, c.updated_at, c.deleted_at, c.deleted_by, c.class_number,
        c.timer_mode, c.distraction_count, c.is_results_reviewed, c.time_limit_area2_seconds,
        c.time_limit_area3_seconds, c.display_order, c.results_released_by, c.version,
        c.status_source, c.reopened_after_closeout_at, c.revised_expected_start,
        c.judge_signed_off_at, c.has_blank, c.hides_known, c.judge_signed_off_by,
        c.results_verified_at, c.results_verified_by, c.ring_phase, c.ring_phase_time,
        c.status_before_close, c.scores_on_paper, c.time_limit_set_at, c.ring,
        c.judging_seconds_per_dog
      FROM public.classes c
     WHERE cardinality(v_trials_out) = 0 OR NOT (c.trial_id = ANY (v_trials_out))
     LIMIT v_max + 1
  ),
  ja AS (
    SELECT a.class_id,
           jsonb_agg(jsonb_build_object(
             'id', a.id, 'person_id', a.person_id, 'status', a.status)) AS assignments
      FROM public.judge_assignments a
     WHERE a.class_id IN (SELECT cls.id FROM cls)
     GROUP BY a.class_id
  )
  SELECT count(*),
         COALESCE(jsonb_agg(
           to_jsonb(cls) || jsonb_build_object(
             'judge_assignments', COALESCE(ja.assignments, '[]'::jsonb))
           ORDER BY cls.updated_at, cls.id), '[]'::jsonb),
         COALESCE(array_agg(cls.id), '{}'),
         COALESCE(array_agg(DISTINCT cls.trial_id) FILTER (WHERE cls.trial_id IS NOT NULL), '{}')
    INTO v_class_count, v_classes, v_class_ids, v_trial_ids
    FROM cls
    LEFT JOIN ja ON ja.class_id = cls.id;

  IF v_class_count > v_max THEN
    RETURN jsonb_build_object('bundle_version', 1, 'too_large', true);
  END IF;

  -- One pass over trials: the rows (excluded shows left out) and, for the trials of the classes
  -- returned (which may belong to an excluded show), the lookups.
  SELECT count(*) FILTER (WHERE x.listed),
         COALESCE(jsonb_agg(x.row_json ORDER BY x.updated_at, x.id) FILTER (WHERE x.listed),
                  '[]'::jsonb),
         COALESCE(jsonb_agg(jsonb_build_object(
           'id', x.id, 'show_id', x.show_id, 'registry_id', x.registry_id))
           FILTER (WHERE x.used), '[]'::jsonb),
         COALESCE(array_agg(DISTINCT x.show_id)
           FILTER (WHERE x.used AND x.show_id IS NOT NULL), '{}'),
         COALESCE(array_agg(DISTINCT COALESCE(NULLIF(btrim(x.registry_id), ''), 'AKC'))
           FILTER (WHERE x.used), '{}')
    INTO v_trial_count, v_trials, v_trial_lookups, v_show_ids, v_orgs
    FROM (
      SELECT t.id, t.show_id, t.registry_id, t.updated_at, to_jsonb(t) AS row_json,
             (cardinality(v_shows) = 0 OR NOT (t.show_id = ANY (v_shows))) IS TRUE AS listed,
             COALESCE(t.id = ANY (v_trial_ids), false) AS used
        FROM public.trials t
       WHERE cardinality(v_shows) = 0 OR NOT (t.show_id = ANY (v_shows))
          OR t.id = ANY (v_trial_ids)
       -- Bounds what gets serialised before the cap check. At most cardinality(v_trial_ids)
       -- of these rows are lookup-only, so a cut set still holds more than p_max_rows listed
       -- trials, and an answer within the cap is never cut.
       LIMIT v_max + cardinality(v_trial_ids) + 1
    ) x;

  IF v_trial_count > v_max THEN
    RETURN jsonb_build_object('bundle_version', 1, 'too_large', true);
  END IF;

  -- The lookups, for the classes returned, each read through its own RLS.
  -- The client falls back to AKC for an unknown registry, so AKC's rules always come along.
  v_orgs := array_append(v_orgs, 'AKC');

  -- get_shows_judges and get_shows_class_hide_counts take at most 200 show ids per call, so
  -- read them in batches of 200, as the client's own reads do (showIdBatches).
  IF cardinality(v_show_ids) > 0 THEN
    FOR v_i IN 0 .. (cardinality(v_show_ids) - 1) / 200 LOOP
      v_batch := v_show_ids[v_i * 200 + 1 : v_i * 200 + 200];
      v_judges := v_judges || COALESCE(
        (SELECT jsonb_agg(to_jsonb(j)) FROM public.get_shows_judges(v_batch) j), '[]'::jsonb);
      v_hide_counts := v_hide_counts || COALESCE(
        (SELECT jsonb_agg(to_jsonb(h)) FROM public.get_shows_class_hide_counts(v_batch) h),
        '[]'::jsonb);
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'bundle_version', 1,
    'trials', v_trials,
    'classes', v_classes,
    'lookups', jsonb_build_object(
      'show_ids', to_jsonb(v_show_ids),
      'trials', v_trial_lookups,
      'show_visibility_settings', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'show_id', s.show_id, 'self_checkin_enabled', s.self_checkin_enabled)), '[]'::jsonb)
          FROM public.show_visibility_settings s WHERE s.show_id = ANY (v_show_ids)),
      'trial_visibility_overrides', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'trial_id', o.trial_id, 'self_checkin_enabled', o.self_checkin_enabled)), '[]'::jsonb)
          FROM public.trial_visibility_overrides o WHERE o.trial_id = ANY (v_trial_ids)),
      'class_visibility_overrides', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'class_id', o.class_id, 'self_checkin_enabled', o.self_checkin_enabled)), '[]'::jsonb)
          FROM public.class_visibility_overrides o WHERE o.class_id = ANY (v_class_ids)),
      'sport_class_rules', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'element', r.element, 'level', r.level, 'section', r.section,
                 'max_time_seconds_fixed', r.max_time_seconds_fixed,
                 'max_time_seconds_min', r.max_time_seconds_min,
                 'max_time_seconds_max', r.max_time_seconds_max,
                 'has_30_second_warning', r.has_30_second_warning,
                 'hide_count_fixed', r.hide_count_fixed, 'hide_count_min', r.hide_count_min,
                 'hide_count_max', r.hide_count_max, 'hides_known', r.hides_known,
                 'distraction_count_min', r.distraction_count_min,
                 'distraction_count_max', r.distraction_count_max,
                 'area_count', r.area_count, 'has_blank', r.has_blank,
                 'timer_mode', r.timer_mode, 'odors', r.odors,
                 'sport_templates', jsonb_build_object('organization', st.organization))),
               '[]'::jsonb)
          FROM public.sport_class_rules r
          JOIN public.sport_templates st ON st.id = r.sport_template_id
         WHERE st.organization = ANY (v_orgs)),
      'judges', v_judges,
      'hide_counts', v_hide_counts
    )
  );
END;
$$;

COMMENT ON FUNCTION public.replication_class_bundle(text, uuid[], uuid[], integer) IS
  'MYK9-3244: counts, then rows plus class lookups, for a cold device''s unscoped trials and classes passes. SECURITY INVOKER: every read runs under the caller''s RLS and column grants.';

REVOKE ALL ON FUNCTION public.replication_class_bundle(text, uuid[], uuid[], integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replication_class_bundle(text, uuid[], uuid[], integer)
  TO authenticated, service_role;
