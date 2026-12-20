-- MYK9-3244: one read for a cold device's unscoped trials and classes passes.
--
-- Plan: docs/plan-startup-sync-bundle.md (workstream 2). On a cold start the unscoped trials and
-- classes passes sent twelve requests: two counts, two row reads and eight class lookups
-- (trial show/registry, three self check-in visibility sources, two sport class rule reads,
-- judge names, hide counts). The device now sends two: this function in 'counts' mode where the
-- two counts were taken, and in 'rows' mode inside the fetch, after each pass captured its
-- guards (account, clean server versions, cleanup cutoff). Measured locally: secretary 137 -> 129,
-- exhibitor 171 -> 158, judge 84 -> 68 requests in the first minute.
--
-- SECURITY INVOKER on purpose: every read runs under the table's own RLS and column grants, the
-- same ones the per-table reads use, and no access rule is restated here. The class columns are
-- the authenticated allowlist (CLASS_AUTHENTICATED_COLUMNS, pinned by a client contract test);
-- selecting a column the caller is not granted fails, so the official-only hide count can never
-- ride along. Judge names and official hide counts come from get_shows_judges and
-- get_shows_class_hide_counts, called exactly as the client calls them, with their own checks.
--
-- Filters mirror the client's per-table reads exactly:
--   trials:  all rows (tombstones included) whose show is not excluded; count: deleted_at is null.
--   classes: all rows whose trial is not excluded, with their judge assignments embedded.
--   An exclusion list applies only when non-empty, and as NOT IN: a NULL parent id is then left
--   out, as PostgREST's not.in leaves it out.
-- Lookups cover only the classes returned. Above p_max_rows rows in either table the answer is
-- {"too_large": true} and the device reads per table as before.
--
-- Output: {"bundle_version": 1, "counts": {"trials": n, "classes": n}}                    (counts)
--         {"bundle_version": 1, "trials": [...], "classes": [...], "lookups": {...}}      (rows)
--
-- Rollback: DROP FUNCTION public.replication_class_bundle(text, uuid[], uuid[], integer);
-- (new function, no previous definition). The client falls back to per-table reads when the
-- call fails, and features.classBundle is off until measured.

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
        c.status_before_close, c.scores_on_paper, c.time_limit_set_at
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
