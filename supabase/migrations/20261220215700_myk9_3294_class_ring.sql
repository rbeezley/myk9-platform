-- MYK9-3294 (My Shows redesign): an optional ring per class.
--
-- Owner decision (2026-12-20): the secretary posts the ring on each class as
-- short text ("Ring 2", "Gym", "Building B"); exhibitors see it on My Shows,
-- Ringside and the judge cards once it is posted. Until now no table held a
-- ring at all, so every "ringNumber" in the app read null.
--
-- The ring is public schedule information, like start_time, so both column
-- allowlists gain it. Each allowlist is restated whole, as every change to it
-- is (the latest restatement is the list the contract tests pin):
-- authenticated = the 20261202175300 list plus ring; anon = the
-- 20261202175300 list plus ring.

ALTER TABLE public.classes
  ADD COLUMN ring text
  CONSTRAINT classes_ring_short CHECK (ring IS NULL OR char_length(btrim(ring)) BETWEEN 1 AND 40);

COMMENT ON COLUMN public.classes.ring IS
  'Where the class runs, as the secretary posts it ("Ring 2", "Gym"). Null until posted. MYK9-3294.';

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
  scores_on_paper, time_limit_set_at, ring
) ON public.classes TO authenticated;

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
  revised_expected_start, judge_signed_off_at, ring
) ON public.classes TO anon;

-- The cold-device class bundle returns exactly the authenticated class select
-- (classBundleColumns.test.ts), so it gains ring too. Copied from the latest
-- definition, 20261220014700_myk9_3244_replication_class_bundle.sql, with only
-- c.ring added to the class column list.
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

  SELECT count(*) INTO v_trial_count FROM public.trials t
   WHERE cardinality(v_shows) = 0 OR NOT (t.show_id = ANY (v_shows));
  SELECT count(*) INTO v_class_count FROM public.classes c
   WHERE cardinality(v_trials_out) = 0 OR NOT (c.trial_id = ANY (v_trials_out));
  IF v_trial_count > v_max OR v_class_count > v_max THEN
    RETURN jsonb_build_object('bundle_version', 1, 'too_large', true);
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.updated_at, t.id), '[]'::jsonb)
    INTO v_trials
    FROM public.trials t
   WHERE cardinality(v_shows) = 0 OR NOT (t.show_id = ANY (v_shows));

  SELECT COALESCE(jsonb_agg(r.row_json ORDER BY r.updated_at, r.id), '[]'::jsonb),
         COALESCE(array_agg(r.id), '{}'),
         COALESCE(array_agg(DISTINCT r.trial_id) FILTER (WHERE r.trial_id IS NOT NULL), '{}')
    INTO v_classes, v_class_ids, v_trial_ids
    FROM (
      SELECT c.id, c.trial_id, c.updated_at,
             to_jsonb(x) || jsonb_build_object('judge_assignments', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                        'id', ja.id, 'person_id', ja.person_id, 'status', ja.status))
                 FROM public.judge_assignments ja
                WHERE ja.class_id = c.id), '[]'::jsonb)) AS row_json
        FROM public.classes c
        CROSS JOIN LATERAL (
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
        c.status_before_close, c.scores_on_paper, c.time_limit_set_at, c.ring
        ) x
       WHERE cardinality(v_trials_out) = 0 OR NOT (c.trial_id = ANY (v_trials_out))
    ) r;

  -- The lookups, for the classes returned, each read through its own RLS.
  SELECT COALESCE(array_agg(DISTINCT t.show_id) FILTER (WHERE t.show_id IS NOT NULL), '{}'),
         COALESCE(array_agg(DISTINCT COALESCE(NULLIF(btrim(t.registry_id), ''), 'AKC')), '{}')
    INTO v_show_ids, v_orgs
    FROM public.trials t
   WHERE t.id = ANY (v_trial_ids);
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
      'trials', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'id', t.id, 'show_id', t.show_id, 'registry_id', t.registry_id)), '[]'::jsonb)
          FROM public.trials t WHERE t.id = ANY (v_trial_ids)),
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
