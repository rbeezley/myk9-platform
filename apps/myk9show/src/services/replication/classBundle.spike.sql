-- MYK9-3244 SPIKE ONLY: local stack, never pushed.
create or replace function public.replication_class_bundle(
  p_mode text,                       -- 'counts' | 'rows'
  p_excluded_show_ids uuid[] default '{}',
  p_excluded_trial_ids uuid[] default '{}',
  p_trials_since timestamptz default null,
  p_classes_since timestamptz default null,
  p_max_rows integer default 2000
) returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_trials jsonb; v_classes jsonb; v_trial_count bigint; v_class_count bigint;
  v_class_ids uuid[]; v_trial_ids uuid[]; v_show_ids uuid[]; v_orgs text[];
begin
  if p_mode = 'counts' then
    select count(*) into v_trial_count from public.trials t
      where t.deleted_at is null and (cardinality(coalesce(p_excluded_show_ids, '{}')) = 0 or not (t.show_id = any(p_excluded_show_ids)));
    select count(*) into v_class_count from public.classes c
      where (cardinality(coalesce(p_excluded_trial_ids, '{}')) = 0 or not (c.trial_id = any(p_excluded_trial_ids)));
    return jsonb_build_object('bundle_version', 1, 'counts',
      jsonb_build_object('trials', v_trial_count, 'classes', v_class_count));
  end if;
  if p_mode <> 'rows' then raise exception 'unknown mode %', p_mode; end if;

  -- Size check first: over the cap the device reads per table as today.
  select count(*) into v_trial_count from public.trials t
    where (p_trials_since is null or t.updated_at > p_trials_since)
      and (cardinality(coalesce(p_excluded_show_ids, '{}')) = 0 or not (t.show_id = any(p_excluded_show_ids)));
  select count(*) into v_class_count from public.classes c
    where (p_classes_since is null or c.updated_at > p_classes_since)
      and (cardinality(coalesce(p_excluded_trial_ids, '{}')) = 0 or not (c.trial_id = any(p_excluded_trial_ids)));
  if v_trial_count > p_max_rows or v_class_count > p_max_rows then
    return jsonb_build_object('bundle_version', 1, 'too_large', true);
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.updated_at, t.id), '[]') into v_trials
    from public.trials t
    where (p_trials_since is null or t.updated_at > p_trials_since)
      and (cardinality(coalesce(p_excluded_show_ids, '{}')) = 0 or not (t.show_id = any(p_excluded_show_ids)));

  select coalesce(jsonb_agg(r.j order by r.updated_at, r.id), '[]'), array_agg(r.id)
    into v_classes, v_class_ids
  from (
    select c.id, c.updated_at,
      to_jsonb(x) || jsonb_build_object('judge_assignments', coalesce((
        select jsonb_agg(jsonb_build_object('id', ja.id, 'person_id', ja.person_id, 'status', ja.status))
        from public.judge_assignments ja where ja.class_id = c.id), '[]')) as j
    from public.classes c
    cross join lateral (select c.id, c.trial_id, c.name, c.description, c.level, c.element, c.section, c.competition_type, c.entry_fee, c.max_entries, c.allow_waitlist, c.max_dogs_per_handler, c.breed_restrictions, c.jump_heights, c.age_min, c.age_max, c.height_min, c.height_max, c.handler_age_min, c.handler_age_max, c.start_time, c.estimated_duration, c.actual_start_time, c.actual_end_time, c.status, c.time_limit_seconds, c.num_areas, c.max_faults, c.qualifying_threshold, c.is_scoring_finalized, c.results_released_at, c.dogs_ahead_notification_count, c.total_entries_count, c.checked_in_count, c.scored_count, c.created_at, c.updated_at, c.deleted_at, c.deleted_by, c.class_number, c.timer_mode, c.distraction_count, c.is_results_reviewed, c.time_limit_area2_seconds, c.time_limit_area3_seconds, c.display_order, c.results_released_by, c.version, c.status_source, c.reopened_after_closeout_at, c.revised_expected_start, c.judge_signed_off_at, c.has_blank, c.hides_known, c.judge_signed_off_by, c.results_verified_at, c.results_verified_by, c.ring_phase, c.ring_phase_time, c.status_before_close, c.scores_on_paper, c.time_limit_set_at) x
    where (p_classes_since is null or c.updated_at > p_classes_since)
      and (cardinality(coalesce(p_excluded_trial_ids, '{}')) = 0 or not (c.trial_id = any(p_excluded_trial_ids)))
  ) r;

  -- Lookups for the classes returned, each through its own RLS.
  select array_agg(distinct c.trial_id) into v_trial_ids from public.classes c where c.id = any(coalesce(v_class_ids,'{}'));
  select array_agg(distinct t.show_id), array_agg(distinct coalesce(nullif(btrim(t.registry_id), ''), 'AKC'))
    into v_show_ids, v_orgs from public.trials t where t.id = any(coalesce(v_trial_ids,'{}'));
  v_show_ids := array_remove(v_show_ids, null);
  v_orgs := array_append(coalesce(v_orgs,'{}'), 'AKC');

  return jsonb_build_object(
    'bundle_version', 1,
    'trials', v_trials,
    'classes', v_classes,
    'lookups', jsonb_build_object(
      'trials', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'show_id', t.show_id, 'registry_id', t.registry_id)), '[]')
                 from public.trials t where t.id = any(coalesce(v_trial_ids,'{}'))),
      'show_visibility_settings', (select coalesce(jsonb_agg(jsonb_build_object('show_id', s.show_id, 'self_checkin_enabled', s.self_checkin_enabled)), '[]')
                 from public.show_visibility_settings s where s.show_id = any(coalesce(v_show_ids,'{}'))),
      'trial_visibility_overrides', (select coalesce(jsonb_agg(jsonb_build_object('trial_id', o.trial_id, 'self_checkin_enabled', o.self_checkin_enabled)), '[]')
                 from public.trial_visibility_overrides o where o.trial_id = any(coalesce(v_trial_ids,'{}'))),
      'class_visibility_overrides', (select coalesce(jsonb_agg(jsonb_build_object('class_id', o.class_id, 'self_checkin_enabled', o.self_checkin_enabled)), '[]')
                 from public.class_visibility_overrides o where o.class_id = any(coalesce(v_class_ids,'{}'))),
      'sport_class_rules', (select coalesce(jsonb_agg(jsonb_build_object(
                    'element', r.element, 'level', r.level, 'section', r.section,
                    'max_time_seconds_fixed', r.max_time_seconds_fixed, 'max_time_seconds_min', r.max_time_seconds_min,
                    'max_time_seconds_max', r.max_time_seconds_max, 'has_30_second_warning', r.has_30_second_warning,
                    'hide_count_fixed', r.hide_count_fixed, 'hide_count_min', r.hide_count_min, 'hide_count_max', r.hide_count_max,
                    'hides_known', r.hides_known, 'distraction_count_min', r.distraction_count_min,
                    'distraction_count_max', r.distraction_count_max, 'area_count', r.area_count, 'has_blank', r.has_blank,
                    'timer_mode', r.timer_mode, 'odors', r.odors,
                    'sport_templates', jsonb_build_object('organization', st.organization))), '[]')
                 from public.sport_class_rules r join public.sport_templates st on st.id = r.sport_template_id
                 where st.organization = any(v_orgs)),
      'judges', (select coalesce(jsonb_agg(to_jsonb(j)), '[]') from public.get_shows_judges(coalesce(v_show_ids,'{}')) j),
      'hide_counts', (select coalesce(jsonb_agg(to_jsonb(h)), '[]') from public.get_shows_class_hide_counts(coalesce(v_show_ids,'{}')) h),
      'show_ids', to_jsonb(coalesce(v_show_ids,'{}'))
    )
  );
end;
$$;
revoke all on function public.replication_class_bundle(text, uuid[], uuid[], timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.replication_class_bundle(text, uuid[], uuid[], timestamptz, timestamptz, integer) to authenticated;
notify pgrst, 'reload schema';
