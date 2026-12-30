-- MYK9-3244 (migration 20261220014700): public.replication_class_bundle(text, uuid[], uuid[], integer).
--
--   A1  SECURITY INVOKER, empty search_path, STABLE; EXECUTE for authenticated and service_role,
--       not anon or PUBLIC; the body never names the official-only class column num_hides.
--   F1  Fixtures mean what the cases say: the secretary reads show 101's trial and class, the
--       outsider reads none of the fixture trials or classes.
--   P1  Parity, for every caller (the show's secretary, another club's secretary, an outsider, an
--       assigned and an unassigned judge, a steward, a site admin, an exhibitor waiting on a class
--       and one entered in nothing), over mixed registries (an AKC and a UKC show) and a deleted parent
--       show: the bundle's trial and
--       class ids equal the caller's own RLS-filtered reads (tombstoned trial included in rows);
--       the counts equal the caller's own counts (live trials only); each class carries exactly
--       the authenticated column allowlist plus judge_assignments, whose ids equal the caller's
--       own read of that class's assignments; the lookups equal the caller's own reads of the
--       trials, the three visibility sources, the sport_class_rules rows (as the client's
--       sport_templates!inner(organization) read returns them, for the trials' registries plus
--       AKC), get_shows_judges and get_shows_class_hide_counts.
--   M1  A definer variant of the same body returns the hidden show's class to the outsider, so P1
--       can fail.
--   X1  Exclusions: an excluded show's trials and an excluded trial's classes are left out of
--       rows and counts.
--   X4  An excluded show's trial whose class is returned is left out of rows and kept in lookups.
--   X5  Over p_max_rows trials with no classes is too_large.
--   X6  Listed trials exactly at the cap plus two lookup-only trials: nothing is cut.
--   X2  Over p_max_rows rows the answer is {"too_large": true} and nothing else.
--   X3  An unknown mode raises 22023.
--   R2  anon cannot call it (42501).
--   B1  Over 200 shows (the enrichment RPCs' per-call cap) the rows answer still comes back, and
--       its judges and hide counts equal the caller's own reads in batches of 200.
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.

BEGIN;

CREATE FUNCTION pg_temp.expect_eq(p_actual text, p_expected text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_actual, p_expected;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$f$;

-- Fixture ids: 00000000-0000-0000-0000-000003244<nnn>.
CREATE FUNCTION pg_temp.fid(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003244' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.act_as(p_auth_suffix text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.fid(p_auth_suffix)::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'sub', pg_temp.fid(p_auth_suffix), 'role', 'authenticated')::text, true);
END;
$f$;

DO $$
DECLARE
  v_fn constant text := 'public.replication_class_bundle(text, uuid[], uuid[], integer)';
BEGIN
  PERFORM pg_temp.expect_eq(
    (SELECT p.prosecdef || ' ' || array_to_string(p.proconfig, ',') || ' ' || p.provolatile::text
       FROM pg_proc p WHERE p.oid = v_fn::regprocedure),
    'false search_path="" s', 'A1 SECURITY INVOKER, empty search_path, STABLE');
  PERFORM pg_temp.expect_eq(
    has_function_privilege('anon', v_fn, 'EXECUTE') || ' '
      || has_function_privilege('authenticated', v_fn, 'EXECUTE') || ' '
      || has_function_privilege('service_role', v_fn, 'EXECUTE'),
    'false true true', 'A1 EXECUTE: authenticated and service_role, not anon');
  PERFORM pg_temp.expect_eq(
    (SELECT count(*)::text FROM pg_proc p, aclexplode(p.proacl) a
      WHERE p.oid = v_fn::regprocedure AND a.grantee = 0),
    '0', 'A1 no PUBLIC grant');
  PERFORM pg_temp.expect_eq(
    (pg_get_functiondef(v_fn::regprocedure) LIKE '%num_hides%')::text,
    'false', 'A1 the body never reads the official-only hide count column');
END;
$$;

-- M1 needs a copy of the body that runs as its owner (the test runner, who bypasses RLS).
DO $$
DECLARE
  v_def text := pg_get_functiondef(
    'public.replication_class_bundle(text, uuid[], uuid[], integer)'::regprocedure);
BEGIN
  v_def := replace(v_def, 'public.replication_class_bundle(', 'pg_temp.definer_variant(');
  v_def := replace(v_def, 'LANGUAGE plpgsql', 'LANGUAGE plpgsql SECURITY DEFINER');
  IF v_def NOT LIKE '%pg_temp.definer_variant(%' OR v_def NOT LIKE '%SECURITY DEFINER%' THEN
    RAISE EXCEPTION 'FAIL M1 could not build the definer variant';
  END IF;
  EXECUTE v_def;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.definer_variant(text, uuid[], uuid[], integer) TO authenticated;

-- Fixtures. Club 001 with draft show 101: trial 201 (class 301), tombstoned trial 203.
-- Club 002 with draft show 102: trial 202 (class 302). Secretary 011 (auth 021) of club 001;
-- outsider 012 (auth 022) with no role; judge 013 (auth 023) confirmed on class 301; judge 014
-- (no account) on class 302; exhibitor 016 (auth 026) owns a dog and waits for class 301.
-- Visibility settings and overrides exist on both shows.
INSERT INTO public.clubs (id, name)
VALUES (pg_temp.fid('001'), 'MYK9-3244 Club'), (pg_temp.fid('002'), 'MYK9-3244 Other Club');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  (pg_temp.fid('011'), 'MYK9-3244', 'Secretary', 'myk9-3244-sec@example.test'),
  (pg_temp.fid('012'), 'MYK9-3244', 'Outsider', 'myk9-3244-out@example.test'),
  (pg_temp.fid('013'), 'MYK9-3244', 'Judge', 'myk9-3244-judge@example.test'),
  (pg_temp.fid('014'), 'MYK9-3244', 'OtherJudge', 'myk9-3244-judge2@example.test'),
  (pg_temp.fid('016'), 'MYK9-3244', 'Exhibitor', 'myk9-3244-exh@example.test'),
  (pg_temp.fid('017'), 'MYK9-3244', 'OtherSecretary', 'myk9-3244-sec2@example.test'),
  (pg_temp.fid('018'), 'MYK9-3244', 'UnassignedJudge', 'myk9-3244-judge3@example.test'),
  (pg_temp.fid('019'), 'MYK9-3244', 'Steward', 'myk9-3244-steward@example.test'),
  (pg_temp.fid('020'), 'MYK9-3244', 'SiteAdmin', 'myk9-3244-admin@example.test'),
  (pg_temp.fid('025'), 'MYK9-3244', 'NewExhibitor', 'myk9-3244-exh2@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.fid(v.auth_suffix), '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', v.email, '', now(), now(), now(),
       '{}', '{}', false, false, false
FROM (VALUES
  ('021', 'myk9-3244-sec@example.test'),
  ('022', 'myk9-3244-out@example.test'),
  ('023', 'myk9-3244-judge@example.test'),
  ('026', 'myk9-3244-exh@example.test'),
  ('027', 'myk9-3244-sec2@example.test'),
  ('028', 'myk9-3244-judge3@example.test'),
  ('029', 'myk9-3244-steward@example.test'),
  ('030', 'myk9-3244-admin@example.test'),
  ('035', 'myk9-3244-exh2@example.test')
) AS v(auth_suffix, email);

UPDATE public.people p
SET auth_user_id = pg_temp.fid(v.auth_suffix)
FROM (VALUES ('011', '021'), ('012', '022'), ('013', '023'), ('016', '026'), ('017', '027'),
             ('018', '028'), ('019', '029'), ('020', '030'), ('025', '035'))
  AS v(person_suffix, auth_suffix)
WHERE p.id = pg_temp.fid(v.person_suffix);


INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
VALUES (pg_temp.fid('101'), 'MYK9-3244 Show', 'AKC',
        current_date + 30, current_date + 30, 'draft', pg_temp.fid('001')),
       (pg_temp.fid('102'), 'MYK9-3244 Other Show', 'AKC',
        current_date + 30, current_date + 30, 'draft', pg_temp.fid('002')),
       (pg_temp.fid('103'), 'MYK9-3244 Deleted Show', 'AKC',
        current_date + 30, current_date + 30, 'draft', pg_temp.fid('001')),
       (pg_temp.fid('104'), 'MYK9-3244 UKC Show', 'UKC',
        current_date + 30, current_date + 30, 'draft', pg_temp.fid('001'));
-- A deleted parent: show 103 is soft-deleted while its trial and class are not.
UPDATE public.shows SET deleted_at = now() WHERE id = pg_temp.fid('103');

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
SELECT pg_temp.fid(v.person), r.id, v.club, v.show, true, pg_temp.fid(v.auth)
FROM (VALUES
  ('011', '021', 'secretary', pg_temp.fid('001'), NULL::uuid),
  ('017', '027', 'secretary', pg_temp.fid('002'), NULL),
  ('018', '028', 'judge', NULL, NULL),
  ('019', '029', 'steward', pg_temp.fid('001'), pg_temp.fid('101')),
  ('020', '030', 'site_admin', NULL, NULL)
) AS v(person, auth, role, club, show)
JOIN public.roles r ON r.name = v.role;

INSERT INTO public.trials (id, show_id, name, date, deleted_at, registry_id)
VALUES (pg_temp.fid('201'), pg_temp.fid('101'), 'MYK9-3244 Trial', current_date + 30, NULL, 'AKC'),
       (pg_temp.fid('202'), pg_temp.fid('102'), 'MYK9-3244 Other Trial', current_date + 30, NULL,
        'AKC'),
       (pg_temp.fid('203'), pg_temp.fid('101'), 'MYK9-3244 Deleted Trial', current_date + 30,
        now(), 'AKC'),
       (pg_temp.fid('204'), pg_temp.fid('104'), 'MYK9-3244 UKC Trial', current_date + 30, NULL,
        'UKC'),
       (pg_temp.fid('206'), pg_temp.fid('103'), 'MYK9-3244 Orphan Trial', current_date + 30, NULL,
        'AKC');

INSERT INTO public.classes (id, trial_id, name, status, element, level)
VALUES (pg_temp.fid('301'), pg_temp.fid('201'), 'Container Novice', 'upcoming',
        'Container', 'Novice'),
       (pg_temp.fid('302'), pg_temp.fid('202'), 'Container Novice', 'upcoming',
        'Container', 'Novice'),
       (pg_temp.fid('303'), pg_temp.fid('204'), 'Interior Novice', 'upcoming',
        'Interior', 'Novice'),
       (pg_temp.fid('306'), pg_temp.fid('206'), 'Container Novice', 'upcoming',
        'Container', 'Novice');

INSERT INTO public.judge_assignments (id, person_id, show_id, trial_id, class_id, status)
VALUES (pg_temp.fid('601'), pg_temp.fid('013'), pg_temp.fid('101'), pg_temp.fid('201'),
        pg_temp.fid('301'), 'confirmed'),
       (pg_temp.fid('602'), pg_temp.fid('014'), pg_temp.fid('102'), pg_temp.fid('202'),
        pg_temp.fid('302'), 'confirmed');

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES (pg_temp.fid('401'), 'MYK9-3244 Alpha', 'Alpha', 'Beagle', pg_temp.fid('016'));

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.fid(v.person), pg_temp.fid(v.auth)
FROM (VALUES ('016', '026'), ('025', '035')) AS v(person, auth)
WHERE NOT EXISTS (
  SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.fid(v.auth));

INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position)
SELECT pg_temp.fid('801'), pg_temp.fid('301'), ep.id, pg_temp.fid('401'), 1
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.fid('026');

INSERT INTO public.show_visibility_settings (show_id, self_checkin_enabled)
VALUES (pg_temp.fid('101'), true), (pg_temp.fid('102'), false)
ON CONFLICT (show_id) DO UPDATE SET self_checkin_enabled = EXCLUDED.self_checkin_enabled;
INSERT INTO public.trial_visibility_overrides (trial_id, self_checkin_enabled)
VALUES (pg_temp.fid('201'), false), (pg_temp.fid('202'), true);
INSERT INTO public.class_visibility_overrides (class_id, self_checkin_enabled)
VALUES (pg_temp.fid('301'), true), (pg_temp.fid('302'), false);

-- The bundle as one caller, from the real function or the definer variant.
CREATE FUNCTION pg_temp.bundle(p_auth text, p_mode text, p_shows uuid[] DEFAULT '{}',
                               p_trials uuid[] DEFAULT '{}', p_max integer DEFAULT 2000,
                               p_definer boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE
  v_answer jsonb;
BEGIN
  PERFORM pg_temp.act_as(p_auth);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF p_definer THEN
    v_answer := pg_temp.definer_variant(p_mode, p_shows, p_trials, p_max);
  ELSE
    v_answer := public.replication_class_bundle(p_mode, p_shows, p_trials, p_max);
  END IF;
  EXECUTE 'RESET ROLE';
  RETURN v_answer;
END;
$f$;

-- A query's single text answer, run as one caller under RLS.
CREATE FUNCTION pg_temp.as_caller(p_auth text, p_sql text)
RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
  v_out text;
BEGIN
  PERFORM pg_temp.act_as(p_auth);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE p_sql INTO v_out;
  EXECUTE 'RESET ROLE';
  RETURN v_out;
END;
$f$;

-- Sorted ids of a jsonb array of objects, by key.
CREATE FUNCTION pg_temp.ids(p_rows jsonb, p_key text DEFAULT 'id')
RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT coalesce(string_agg(e ->> p_key, ',' ORDER BY e ->> p_key), '')
  FROM jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) e
$f$;

-- Sorted canonical text of a jsonb array's elements.
CREATE FUNCTION pg_temp.canon(p_rows jsonb)
RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT coalesce(string_agg(e::text, '|' ORDER BY e::text), '')
  FROM jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) e
$f$;

-- F1: the fixtures mean what the cases say.
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(pg_temp.as_caller('021',
    format('SELECT string_agg(id::text, '','' ORDER BY id) FROM public.classes WHERE id IN (%L, %L)',
      pg_temp.fid('301'), pg_temp.fid('302'))),
    pg_temp.fid('301')::text, 'F1 the secretary reads class 301 and not 302');
  PERFORM pg_temp.expect_eq(pg_temp.as_caller('022',
    format('SELECT count(*)::text FROM public.trials WHERE id IN (%L, %L, %L)',
      pg_temp.fid('201'), pg_temp.fid('202'), pg_temp.fid('203'))),
    '0', 'F1 the outsider reads none of the fixture trials');
  PERFORM pg_temp.expect_eq(pg_temp.as_caller('022',
    format('SELECT count(*)::text FROM public.classes WHERE id IN (%L, %L)',
      pg_temp.fid('301'), pg_temp.fid('302'))),
    '0', 'F1 the outsider reads none of the fixture classes');
END;
$$;

-- P1: parity with each caller's own reads.
CREATE FUNCTION pg_temp.parity(p_auth text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  v_rows jsonb := pg_temp.bundle(p_auth, 'rows');
  v_counts jsonb := pg_temp.bundle(p_auth, 'counts');
  v_lookups jsonb := v_rows -> 'lookups';
  v_class jsonb;
  v_class_ids text;
  v_trial_ids text;
  v_show_ids text;
  v_expected_keys constant text :=
    'actual_end_time,actual_start_time,age_max,age_min,allow_waitlist,breed_restrictions,'
    || 'checked_in_count,class_number,competition_type,created_at,deleted_at,deleted_by,'
    || 'description,display_order,distraction_count,dogs_ahead_notification_count,element,'
    || 'entry_fee,estimated_duration,handler_age_max,handler_age_min,has_blank,height_max,'
    || 'height_min,hides_known,id,is_results_reviewed,is_scoring_finalized,'
    || 'judge_assignments,judge_signed_off_at,judge_signed_off_by,judging_seconds_per_dog,'
    || 'jump_heights,level,'
    || 'max_dogs_per_handler,max_entries,max_faults,name,num_areas,qualifying_threshold,'
    || 'reopened_after_closeout_at,results_released_at,results_released_by,'
    || 'results_verified_at,results_verified_by,revised_expected_start,ring,ring_phase,'
    || 'ring_phase_time,scored_count,scores_on_paper,section,start_time,status,'
    || 'status_before_close,status_source,time_limit_area2_seconds,time_limit_area3_seconds,'
    || 'time_limit_seconds,time_limit_set_at,timer_mode,total_entries_count,trial_id,'
    || 'updated_at,version';
BEGIN
  PERFORM pg_temp.expect_eq(pg_temp.ids(v_rows -> 'trials'),
    coalesce(pg_temp.as_caller(p_auth,
      'SELECT string_agg(id::text, '','' ORDER BY id::text) FROM public.trials'), ''),
    'P1 ' || p_label || ': trial rows (tombstones included) match the caller''s read');
  PERFORM pg_temp.expect_eq(pg_temp.ids(v_rows -> 'classes'),
    coalesce(pg_temp.as_caller(p_auth,
      'SELECT string_agg(id::text, '','' ORDER BY id::text) FROM public.classes'), ''),
    'P1 ' || p_label || ': class rows match the caller''s read');
  PERFORM pg_temp.expect_eq(v_counts -> 'counts' ->> 'trials',
    pg_temp.as_caller(p_auth, 'SELECT count(*)::text FROM public.trials WHERE deleted_at IS NULL'),
    'P1 ' || p_label || ': trial count is the caller''s live count');
  PERFORM pg_temp.expect_eq(v_counts -> 'counts' ->> 'classes',
    pg_temp.as_caller(p_auth, 'SELECT count(*)::text FROM public.classes'),
    'P1 ' || p_label || ': class count is the caller''s count');

  -- One check per class, reported once per caller.
  FOR v_class IN SELECT e FROM jsonb_array_elements(v_rows -> 'classes') e LOOP
    IF (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(v_class) k)
         IS DISTINCT FROM v_expected_keys THEN
      RAISE EXCEPTION 'FAIL P1 %: class % columns are not the authenticated allowlist',
        p_label, v_class ->> 'id';
    END IF;
    IF pg_temp.ids(v_class -> 'judge_assignments') IS DISTINCT FROM
       coalesce(pg_temp.as_caller(p_auth, format(
         'SELECT string_agg(id::text, '','' ORDER BY id::text) FROM public.judge_assignments '
         || 'WHERE class_id = %L', v_class ->> 'id')), '') THEN
      RAISE EXCEPTION 'FAIL P1 %: class % assignments differ from the caller''s read',
        p_label, v_class ->> 'id';
    END IF;
    IF (v_class - 'judge_assignments') IS DISTINCT FROM (SELECT to_jsonb(r) - 'num_hides' - 'results_inputs_updated_at'
         - 'results_verified_fingerprint' FROM public.classes r WHERE r.id = (v_class ->> 'id')::uuid) THEN
      RAISE EXCEPTION 'FAIL P1 %: class % values differ from the stored row', p_label, v_class ->> 'id';
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS P1 %: every class carries the allowlist, its readable assignments and the stored values',
    p_label;

  v_class_ids := coalesce((SELECT string_agg(quote_literal(e ->> 'id'), ',')
    FROM jsonb_array_elements(v_rows -> 'classes') e), 'NULL');
  v_trial_ids := coalesce(pg_temp.as_caller(p_auth, format(
    'SELECT string_agg(DISTINCT quote_literal(trial_id::text), '','') FROM public.classes '
    || 'WHERE id IN (%s)', v_class_ids)), 'NULL');
  PERFORM pg_temp.expect_eq(pg_temp.canon(v_lookups -> 'trials'),
    coalesce(pg_temp.as_caller(p_auth, format(
      'SELECT string_agg(j::text, ''|'' ORDER BY j::text) FROM (SELECT jsonb_build_object('
      || '''id'', id, ''show_id'', show_id, ''registry_id'', registry_id) j '
      || 'FROM public.trials WHERE id IN (%s)) q', v_trial_ids)), ''),
    'P1 ' || p_label || ': trial lookups match the caller''s read');
  v_show_ids := coalesce(pg_temp.as_caller(p_auth, format(
    'SELECT string_agg(DISTINCT quote_literal(show_id::text), '','') FROM public.trials '
    || 'WHERE id IN (%s)', v_trial_ids)), 'NULL');
  PERFORM pg_temp.expect_eq(pg_temp.canon(v_lookups -> 'show_visibility_settings'),
    coalesce(pg_temp.as_caller(p_auth, format(
      'SELECT string_agg(j::text, ''|'' ORDER BY j::text) FROM (SELECT jsonb_build_object('
      || '''show_id'', show_id, ''self_checkin_enabled'', self_checkin_enabled) j '
      || 'FROM public.show_visibility_settings WHERE show_id IN (%s)) q', v_show_ids)), ''),
    'P1 ' || p_label || ': show visibility lookups match the caller''s read');
  PERFORM pg_temp.expect_eq(pg_temp.canon(v_lookups -> 'trial_visibility_overrides'),
    coalesce(pg_temp.as_caller(p_auth, format(
      'SELECT string_agg(j::text, ''|'' ORDER BY j::text) FROM (SELECT jsonb_build_object('
      || '''trial_id'', trial_id, ''self_checkin_enabled'', self_checkin_enabled) j '
      || 'FROM public.trial_visibility_overrides WHERE trial_id IN (%s)) q', v_trial_ids)), ''),
    'P1 ' || p_label || ': trial override lookups match the caller''s read');
  PERFORM pg_temp.expect_eq(pg_temp.canon(v_lookups -> 'class_visibility_overrides'),
    coalesce(pg_temp.as_caller(p_auth, format(
      'SELECT string_agg(j::text, ''|'' ORDER BY j::text) FROM (SELECT jsonb_build_object('
      || '''class_id'', class_id, ''self_checkin_enabled'', self_checkin_enabled) j '
      || 'FROM public.class_visibility_overrides WHERE class_id IN (%s)) q', v_class_ids)), ''),
    'P1 ' || p_label || ': class override lookups match the caller''s read');
  -- The rules, as the client's sport_templates!inner(organization) read returns them, for the
  -- registries of the caller's trial lookups (blank reads as AKC) plus AKC.
  PERFORM pg_temp.expect_eq(pg_temp.canon(v_lookups -> 'sport_class_rules'),
    coalesce(pg_temp.as_caller(p_auth, format(
      'SELECT string_agg(to_jsonb(q)::text, ''|'' ORDER BY to_jsonb(q)::text) FROM ('
      || 'SELECT r.element, r.level, r.section, r.max_time_seconds_fixed, r.max_time_seconds_min,'
      || ' r.max_time_seconds_max, r.has_30_second_warning, r.hide_count_fixed, r.hide_count_min,'
      || ' r.hide_count_max, r.hides_known, r.distraction_count_min, r.distraction_count_max,'
      || ' r.area_count, r.has_blank, r.timer_mode, r.odors,'
      || ' jsonb_build_object(''organization'', st.organization) AS sport_templates'
      || ' FROM public.sport_class_rules r JOIN public.sport_templates st'
      || ' ON st.id = r.sport_template_id WHERE st.organization = ANY (%L::text[])) q',
      (SELECT array_agg(DISTINCT coalesce(nullif(btrim(e ->> 'registry_id'), ''), 'AKC'))
                || ARRAY['AKC']
         FROM jsonb_array_elements(v_lookups -> 'trials') e))), ''),
    'P1 ' || p_label || ': rules match the caller''s sport_class_rules read');
  PERFORM pg_temp.expect_eq(pg_temp.canon(v_lookups -> 'judges'),
    coalesce(pg_temp.as_caller(p_auth, format(
      'SELECT string_agg(to_jsonb(j)::text, ''|'' ORDER BY to_jsonb(j)::text) '
      || 'FROM public.get_shows_judges(ARRAY[%s]::uuid[]) j', v_show_ids)), ''),
    'P1 ' || p_label || ': judge names match the caller''s get_shows_judges');
  PERFORM pg_temp.expect_eq(pg_temp.canon(v_lookups -> 'hide_counts'),
    coalesce(pg_temp.as_caller(p_auth, format(
      'SELECT string_agg(to_jsonb(h)::text, ''|'' ORDER BY to_jsonb(h)::text) '
      || 'FROM public.get_shows_class_hide_counts(ARRAY[%s]::uuid[]) h', v_show_ids)), ''),
    'P1 ' || p_label || ': hide counts match the caller''s get_shows_class_hide_counts');
END;
$f$;

SELECT pg_temp.parity('021', 'secretary');
SELECT pg_temp.parity('022', 'outsider');
SELECT pg_temp.parity('023', 'judge');
SELECT pg_temp.parity('026', 'exhibitor');
SELECT pg_temp.parity('027', 'other club secretary');
SELECT pg_temp.parity('028', 'unassigned judge');
SELECT pg_temp.parity('029', 'steward');
SELECT pg_temp.parity('030', 'site admin');
SELECT pg_temp.parity('035', 'exhibitor entered in nothing');

-- The secretary's bundle carries the fixture rows P1 compared (so P1 is not vacuous).
DO $$
DECLARE
  v_rows jsonb := pg_temp.bundle('021', 'rows');
BEGIN
  PERFORM pg_temp.expect_eq(
    (pg_temp.ids(v_rows -> 'trials') LIKE '%' || pg_temp.fid('203')::text || '%')::text,
    'true', 'P1 secretary: the tombstoned trial is in the rows');
  PERFORM pg_temp.expect_eq(
    (SELECT count(*)::text FROM jsonb_array_elements(v_rows -> 'classes') e
      WHERE e ->> 'id' = pg_temp.fid('301')::text
        AND jsonb_array_length(e -> 'judge_assignments') = 1),
    '1', 'P1 secretary: class 301 carries its judge assignment');
  PERFORM pg_temp.expect_eq(
    (SELECT count(*)::text FROM jsonb_array_elements(v_rows -> 'lookups' -> 'class_visibility_overrides') e
      WHERE e ->> 'class_id' = pg_temp.fid('301')::text),
    '1', 'P1 secretary: class 301''s override is in the lookups');
  PERFORM pg_temp.expect_eq(
    (SELECT count(DISTINCT e -> 'sport_templates' ->> 'organization')::text
       FROM jsonb_array_elements(v_rows -> 'lookups' -> 'sport_class_rules') e
      WHERE e -> 'sport_templates' ->> 'organization' IN ('AKC', 'UKC')),
    '2', 'P1 secretary: mixed registries bring both AKC and UKC rules');
  PERFORM pg_temp.expect_eq(
    (pg_temp.ids(v_rows -> 'classes') LIKE '%' || pg_temp.fid('303')::text || '%')::text,
    'true', 'P1 secretary: the UKC show''s class is in the rows');
END;
$$;

-- M1: a definer variant leaks the other club's class to the outsider, so P1 can fail.
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(
    (pg_temp.ids(pg_temp.bundle('022', 'rows', p_definer => true) -> 'classes')
      LIKE '%' || pg_temp.fid('302')::text || '%')::text,
    'true', 'M1 a definer variant would return the hidden class (P1 can fail)');
  PERFORM pg_temp.expect_eq(
    (pg_temp.ids(pg_temp.bundle('022', 'rows') -> 'classes')
      LIKE '%' || pg_temp.fid('302')::text || '%')::text,
    'false', 'M1 the real function does not');
END;
$$;

-- X1: exclusions, as the secretary.
DO $$
DECLARE
  v_rows jsonb := pg_temp.bundle('021', 'rows', ARRAY[pg_temp.fid('101')],
                                 ARRAY[pg_temp.fid('201')]);
  v_counts jsonb := pg_temp.bundle('021', 'counts', ARRAY[pg_temp.fid('101')],
                                   ARRAY[pg_temp.fid('201')]);
BEGIN
  PERFORM pg_temp.expect_eq(pg_temp.ids(v_rows -> 'trials'),
    coalesce(pg_temp.as_caller('021', format(
      'SELECT string_agg(id::text, '','' ORDER BY id::text) FROM public.trials '
      || 'WHERE show_id NOT IN (%L)', pg_temp.fid('101'))), ''),
    'X1 an excluded show''s trials are left out of the rows');
  PERFORM pg_temp.expect_eq(pg_temp.ids(v_rows -> 'classes'),
    coalesce(pg_temp.as_caller('021', format(
      'SELECT string_agg(id::text, '','' ORDER BY id::text) FROM public.classes '
      || 'WHERE trial_id NOT IN (%L)', pg_temp.fid('201'))), ''),
    'X1 an excluded trial''s classes are left out of the rows');
  PERFORM pg_temp.expect_eq(v_counts -> 'counts' ->> 'trials',
    pg_temp.as_caller('021', format(
      'SELECT count(*)::text FROM public.trials WHERE deleted_at IS NULL AND show_id NOT IN (%L)',
      pg_temp.fid('101'))),
    'X1 the trial count leaves the excluded show out');
  PERFORM pg_temp.expect_eq(v_counts -> 'counts' ->> 'classes',
    pg_temp.as_caller('021', format(
      'SELECT count(*)::text FROM public.classes WHERE trial_id NOT IN (%L)', pg_temp.fid('201'))),
    'X1 the class count leaves the excluded trial out');
END;
$$;

-- X4: the two exclusion lists are independent. With show 101 excluded but not trial 201, class 301
-- is still returned, and its trial stays in the lookups while leaving the rows (MYK9-3336: one
-- read of trials serves both).
DO $$
DECLARE
  v_rows jsonb := pg_temp.bundle('021', 'rows', ARRAY[pg_temp.fid('101')]);
BEGIN
  PERFORM pg_temp.expect_eq(
    (pg_temp.ids(v_rows -> 'classes') LIKE '%' || pg_temp.fid('301')::text || '%')::text,
    'true', 'X4 the class of an excluded show''s trial is returned');
  PERFORM pg_temp.expect_eq(
    (pg_temp.ids(v_rows -> 'trials') LIKE '%' || pg_temp.fid('201')::text || '%')::text,
    'false', 'X4 that trial is not in the rows');
  PERFORM pg_temp.expect_eq(
    (SELECT count(*)::text FROM jsonb_array_elements(v_rows -> 'lookups' -> 'trials') e
      WHERE e ->> 'id' = pg_temp.fid('201')::text AND e ->> 'show_id' = pg_temp.fid('101')::text),
    '1', 'X4 that trial is in the lookups');
  PERFORM pg_temp.expect_eq(
    (v_rows -> 'lookups' -> 'show_ids' @> to_jsonb(pg_temp.fid('101')::text))::text,
    'true', 'X4 its show is looked up');
END;
$$;

-- X5: the cap also applies to trials alone.
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(
    pg_temp.bundle('021', 'rows',
      p_trials => ARRAY(SELECT id FROM public.trials), p_max => 1)::text,
    '{"too_large": true, "bundle_version": 1}',
    'X5 too many trials with no classes is too_large');
END;
$$;

-- X2 / X3.
DO $$
BEGIN
  PERFORM pg_temp.expect_eq(pg_temp.bundle('021', 'rows', p_max => 1)::text,
    '{"too_large": true, "bundle_version": 1}', 'X2 over the cap the answer is too_large only');
  BEGIN
    PERFORM pg_temp.bundle('021', 'everything');
    RAISE EXCEPTION 'FAIL X3 an unknown mode was answered';
  EXCEPTION WHEN invalid_parameter_value THEN
    RESET ROLE;
    RAISE NOTICE 'PASS X3 an unknown mode raises 22023';
  END;
END;
$$;

-- X6: with two lookup-only trials and the listed trials exactly at the cap, nothing is cut. The
-- trials read is two rows over p_max_rows, so a bound without the lookup allowance would cut it.
-- Enough trials with no classes that the listed trials outnumber every class the caller reads.
INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
VALUES (pg_temp.fid('105'), 'MYK9-3244 Many Trials', 'AKC',
        current_date + 30, current_date + 30, 'draft', pg_temp.fid('001'));
INSERT INTO public.trials (id, show_id, name, date, registry_id)
SELECT ('00000000-0000-0000-0004-' || lpad(g::text, 12, '0'))::uuid, pg_temp.fid('105'),
       'MYK9-3244 Listed Trial', current_date + 30, 'AKC'
FROM generate_series(1, 100) g;

DO $$
DECLARE
  v_shows constant uuid[] := ARRAY[pg_temp.fid('101'), pg_temp.fid('104')];
  v_full jsonb := pg_temp.bundle('021', 'rows', v_shows);
  v_cap integer := jsonb_array_length(v_full -> 'trials');
  v_capped jsonb := pg_temp.bundle('021', 'rows', v_shows, p_max => v_cap);
BEGIN
  PERFORM pg_temp.expect_eq(
    ((SELECT count(*) FROM jsonb_array_elements(v_full -> 'lookups' -> 'trials') e
       WHERE e ->> 'show_id' IN (v_shows[1]::text, v_shows[2]::text)) >= 2
      AND jsonb_array_length(v_full -> 'classes') <= v_cap)::text,
    'true', 'X6 the case has two lookup-only trials and classes within the cap');
  PERFORM pg_temp.expect_eq(pg_temp.ids(v_capped -> 'trials'), pg_temp.ids(v_full -> 'trials'),
    'X6 the rows at the cap are complete');
  PERFORM pg_temp.expect_eq(pg_temp.ids(v_capped -> 'lookups' -> 'trials'),
    pg_temp.ids(v_full -> 'lookups' -> 'trials'), 'X6 the trial lookups at the cap are complete');
END;
$$;

-- R2: anon is refused outright.
DO $$
BEGIN
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.replication_class_bundle('counts');
    RESET ROLE;
    RAISE EXCEPTION 'FAIL R2 anon called replication_class_bundle';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    RAISE NOTICE 'PASS R2 anon cannot call it (42501)';
  END;
END;
$$;

-- B1: 201 more shows of club 001, each with a trial and a class; judge 013 is confirmed on the
-- class of the last one, so the second batch of 200 carries a judge.
INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
SELECT ('00000000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid, 'MYK9-3244 Batch ' || g,
       'AKC', current_date + 30, current_date + 30, 'draft', pg_temp.fid('001')
FROM generate_series(1, 201) g;
INSERT INTO public.trials (id, show_id, name, date, registry_id)
SELECT ('00000000-0000-0000-0002-' || lpad(g::text, 12, '0'))::uuid,
       ('00000000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid, 'MYK9-3244 Batch',
       current_date + 30, 'AKC'
FROM generate_series(1, 201) g;
INSERT INTO public.classes (id, trial_id, name, status, element, level)
SELECT ('00000000-0000-0000-0003-' || lpad(g::text, 12, '0'))::uuid,
       ('00000000-0000-0000-0002-' || lpad(g::text, 12, '0'))::uuid, 'Container Novice',
       'upcoming', 'Container', 'Novice'
FROM generate_series(1, 201) g;
INSERT INTO public.judge_assignments (person_id, show_id, trial_id, class_id, status)
VALUES (pg_temp.fid('013'), '00000000-0000-0000-0001-000000000201',
        '00000000-0000-0000-0002-000000000201', '00000000-0000-0000-0003-000000000201',
        'confirmed');

DO $$
DECLARE
  v_rows jsonb := pg_temp.bundle('021', 'rows', p_max => 5000);
  v_shows uuid[] := ARRAY(SELECT (e #>> '{}')::uuid
                            FROM jsonb_array_elements(v_rows -> 'lookups' -> 'show_ids') e
                           ORDER BY 1);
  v_judges text := '';
  v_hides text := '';
  v_batch uuid[];
BEGIN
  PERFORM pg_temp.expect_eq((cardinality(v_shows) > 200)::text, 'true',
    'B1 the secretary''s bundle spans more than 200 shows');
  FOR i IN 0 .. (cardinality(v_shows) - 1) / 200 LOOP
    v_batch := v_shows[i * 200 + 1 : i * 200 + 200];
    v_judges := v_judges || '|' || coalesce(pg_temp.as_caller('021', format(
      'SELECT string_agg(to_jsonb(j)::text, ''|'') FROM public.get_shows_judges(%L::uuid[]) j',
      v_batch)), '');
    v_hides := v_hides || '|' || coalesce(pg_temp.as_caller('021', format(
      'SELECT string_agg(to_jsonb(h)::text, ''|'') '
      || 'FROM public.get_shows_class_hide_counts(%L::uuid[]) h', v_batch)), '');
  END LOOP;
  PERFORM pg_temp.expect_eq(pg_temp.canon(v_rows -> 'lookups' -> 'judges'),
    coalesce((SELECT string_agg(x, '|' ORDER BY x)
                FROM unnest(string_to_array(v_judges, '|')) x WHERE x <> ''), ''),
    'B1 judges equal the caller''s get_shows_judges in batches of 200');
  PERFORM pg_temp.expect_eq(
    (pg_temp.canon(v_rows -> 'lookups' -> 'judges')
       LIKE '%00000000-0000-0000-0003-000000000201%')::text,
    'true', 'B1 the judge of the 201st show is in the answer');
  PERFORM pg_temp.expect_eq(pg_temp.canon(v_rows -> 'lookups' -> 'hide_counts'),
    coalesce((SELECT string_agg(x, '|' ORDER BY x)
                FROM unnest(string_to_array(v_hides, '|')) x WHERE x <> ''), ''),
    'B1 hide counts equal the caller''s get_shows_class_hide_counts in batches of 200');
END;
$$;

ROLLBACK;
