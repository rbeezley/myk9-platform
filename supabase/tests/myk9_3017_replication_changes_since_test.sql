-- MYK9-3017 (migration 20261214152900): public.replication_changes_since(jsonb).
--
--   A1  SECURITY INVOKER, empty search_path, STABLE; EXECUTE for authenticated and service_role,
--       not anon or PUBLIC.
--   V1  A secretary of the show sees the print that moved after T: paperwork_prints is true.
--   V2  An outsider cannot read that print: paperwork_prints is false (a hidden row gives no
--       signal), while a definer variant of the same body answers true (M1, so V2 can fail).
--   V3  Nothing moved after T: false for the secretary too.
--   V4  Millisecond rounding: a row in the watermark's own millisecond is not newer; one a
--       millisecond later is.
--   V5  Parity: for every key and both callers, the answer equals the caller's own RLS-filtered
--       EXISTS, at a watermark most fixture rows are newer than and at one none are.
--   V6  Input hygiene: unknown keys are left out; a null, non-string, unparsable or infinite
--       watermark answers true; a non-object argument answers an empty map; server_now is set.
--   R1  Per role, a row the role can read moving answers true and a row it cannot read moving
--       answers false: a judge (judge_assignments), a steward (armbands), an exhibitor
--       (waitlist_entries). Each case also checks the fixture through the role's own read.
--   R2  anon cannot call it (42501).
--   V5 runs for every caller above (secretary, outsider, judge, steward, exhibitor).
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

-- Fixture ids: 00000000-0000-0000-0000-000003017<nnn>.
CREATE FUNCTION pg_temp.fid(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003017' || p_suffix)::uuid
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
  v_fn constant text := 'public.replication_changes_since(jsonb)';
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
END;
$$;

-- M1 needs a copy of the body that runs as its owner (the test runner, who bypasses RLS).
DO $$
DECLARE
  v_def text := pg_get_functiondef('public.replication_changes_since(jsonb)'::regprocedure);
BEGIN
  v_def := replace(v_def, 'public.replication_changes_since(', 'pg_temp.definer_variant(');
  v_def := replace(v_def, 'LANGUAGE plpgsql', 'LANGUAGE plpgsql SECURITY DEFINER');
  IF v_def NOT LIKE '%pg_temp.definer_variant(%' OR v_def NOT LIKE '%SECURITY DEFINER%' THEN
    RAISE EXCEPTION 'FAIL M1 could not build the definer variant';
  END IF;
  EXECUTE v_def;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.definer_variant(jsonb) TO authenticated;

-- Fixtures: club 001, draft show 101; secretary person 011 (auth 021); outsider person 012
-- (auth 022) with no role; one print row 501 on the show.
INSERT INTO public.clubs (id, name) VALUES (pg_temp.fid('001'), 'MYK9-3017 Club');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  (pg_temp.fid('011'), 'MYK9-3017', 'Secretary', 'myk9-3017-sec@example.test'),
  (pg_temp.fid('012'), 'MYK9-3017', 'Outsider', 'myk9-3017-out@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.fid(v.auth_suffix), '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', v.email, '', now(), now(), now(),
       '{}', '{}', false, false, false
FROM (VALUES
  ('021', 'myk9-3017-sec@example.test'),
  ('022', 'myk9-3017-out@example.test')
) AS v(auth_suffix, email);

UPDATE public.people p
SET auth_user_id = pg_temp.fid(v.auth_suffix)
FROM (VALUES ('011', '021'), ('012', '022')) AS v(person_suffix, auth_suffix)
WHERE p.id = pg_temp.fid(v.person_suffix);

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.fid('011'), id, pg_temp.fid('001'), true, pg_temp.fid('021')
FROM public.roles WHERE name = 'secretary';

INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
VALUES (pg_temp.fid('101'), 'MYK9-3017 Show', 'AKC',
        current_date + 30, current_date + 30, 'draft', pg_temp.fid('001'));

INSERT INTO public.paperwork_prints (
  id, show_id, scope_kind, report_id, coverage, fingerprint,
  printed_by, printed_by_name, printed_at
)
VALUES (pg_temp.fid('501'), pg_temp.fid('101'), 'show', 'armband-labels', '{}',
        'sha256:3017', pg_temp.fid('021'), 'Sec', now());

-- Role fixtures (R1). Other club 002 with draft show 102; trial 201 / class 301 on show 101,
-- trial 202 / class 302 on show 102. Judge 013 (auth 023) is assigned on show 101, judge 014 (no
-- account) on show 102. Steward 015 (auth 025) stewards show 101. Exhibitors 016 (auth 026) and
-- 017 (auth 027) each own a dog and wait for class 301.
INSERT INTO public.roles (id, name, description, is_system)
VALUES (pg_temp.fid('901'), 'steward', 'MYK9-3017 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name) VALUES (pg_temp.fid('002'), 'MYK9-3017 Other Club');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  (pg_temp.fid('013'), 'MYK9-3017', 'Judge', 'myk9-3017-judge@example.test'),
  (pg_temp.fid('014'), 'MYK9-3017', 'OtherJudge', 'myk9-3017-judge2@example.test'),
  (pg_temp.fid('015'), 'MYK9-3017', 'Steward', 'myk9-3017-steward@example.test'),
  (pg_temp.fid('016'), 'MYK9-3017', 'Exhibitor', 'myk9-3017-exh@example.test'),
  (pg_temp.fid('017'), 'MYK9-3017', 'OtherExhibitor', 'myk9-3017-exh2@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.fid(v.auth_suffix), '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', v.email, '', now(), now(), now(),
       '{}', '{}', false, false, false
FROM (VALUES
  ('023', 'myk9-3017-judge@example.test'),
  ('025', 'myk9-3017-steward@example.test'),
  ('026', 'myk9-3017-exh@example.test'),
  ('027', 'myk9-3017-exh2@example.test')
) AS v(auth_suffix, email);

UPDATE public.people p
SET auth_user_id = pg_temp.fid(v.auth_suffix)
FROM (VALUES ('013', '023'), ('015', '025'), ('016', '026'), ('017', '027'))
  AS v(person_suffix, auth_suffix)
WHERE p.id = pg_temp.fid(v.person_suffix);

INSERT INTO public.user_roles (user_id, role_id, show_id, is_active, auth_user_id)
SELECT pg_temp.fid('015'), id, pg_temp.fid('101'), true, pg_temp.fid('025')
FROM public.roles WHERE name = 'steward';

INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
VALUES (pg_temp.fid('102'), 'MYK9-3017 Other Show', 'AKC',
        current_date + 30, current_date + 30, 'draft', pg_temp.fid('002'));

INSERT INTO public.trials (id, show_id, name, date)
VALUES (pg_temp.fid('201'), pg_temp.fid('101'), 'MYK9-3017 Trial', current_date + 30),
       (pg_temp.fid('202'), pg_temp.fid('102'), 'MYK9-3017 Other Trial', current_date + 30);

INSERT INTO public.classes (id, trial_id, name, status)
VALUES (pg_temp.fid('301'), pg_temp.fid('201'), 'Container Novice', 'upcoming'),
       (pg_temp.fid('302'), pg_temp.fid('202'), 'Container Novice', 'upcoming');

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES (pg_temp.fid('401'), 'MYK9-3017 Alpha', 'Alpha', 'Beagle', pg_temp.fid('016')),
       (pg_temp.fid('402'), 'MYK9-3017 Bravo', 'Bravo', 'Beagle', pg_temp.fid('017'));

INSERT INTO public.judge_assignments (id, person_id, show_id, trial_id, class_id, status)
VALUES (pg_temp.fid('601'), pg_temp.fid('013'), pg_temp.fid('101'), pg_temp.fid('201'),
        pg_temp.fid('301'), 'confirmed'),
       (pg_temp.fid('602'), pg_temp.fid('014'), pg_temp.fid('102'), pg_temp.fid('202'),
        pg_temp.fid('302'), 'confirmed');

INSERT INTO public.armbands (id, show_id, dog_id, armband_number, assigned_at, is_available)
VALUES (pg_temp.fid('701'), pg_temp.fid('101'), pg_temp.fid('401'), '101', now(), false),
       (pg_temp.fid('702'), pg_temp.fid('102'), pg_temp.fid('402'), '101', now(), false);

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT v.person_id, v.auth_id
FROM (VALUES (pg_temp.fid('016'), pg_temp.fid('026')), (pg_temp.fid('017'), pg_temp.fid('027')))
  AS v(person_id, auth_id)
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = v.auth_id);

INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position)
SELECT pg_temp.fid(v.suffix), pg_temp.fid('301'), ep.id, pg_temp.fid(v.dog), v.pos
FROM (VALUES ('801', '026', '401', 1), ('802', '027', '402', 2)) AS v(suffix, auth, dog, pos)
JOIN public.exhibitor_profiles ep ON ep.auth_user_id = pg_temp.fid(v.auth);

-- Stamp one fixture row's updated_at (triggers bypassed).
CREATE FUNCTION pg_temp.stamp(p_table text, p_suffix text, p_at timestamptz)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  SET LOCAL session_replication_role = replica;
  EXECUTE format('UPDATE public.%I SET updated_at = $1 WHERE id = $2', p_table)
    USING p_at, pg_temp.fid(p_suffix);
  SET LOCAL session_replication_role = origin;
END;
$f$;

-- Backdate every R1 row, so each case moves exactly one.
SELECT pg_temp.stamp(v.t, v.id, '2000-01-01')
FROM (VALUES ('judge_assignments', '601'), ('judge_assignments', '602'),
             ('armbands', '701'), ('armbands', '702'),
             ('waitlist_entries', '801'), ('waitlist_entries', '802')) AS v(t, id);

-- Pin the print's updated_at (trigger bypassed): 2030-01-01 00:00:00.0005 UTC.
CREATE FUNCTION pg_temp.set_print_updated_at(p_at timestamptz)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE public.paperwork_prints SET updated_at = p_at WHERE id = pg_temp.fid('501');
  SET LOCAL session_replication_role = origin;
END;
$f$;
SELECT pg_temp.set_print_updated_at('2030-01-01 00:00:00.0005+00');

-- The answer for one key, as one caller, from the real function or the definer variant.
CREATE FUNCTION pg_temp.ask(p_auth_suffix text, p_key text, p_watermark text,
                            p_definer boolean DEFAULT false)
RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
  v_answer jsonb;
BEGIN
  PERFORM pg_temp.act_as(p_auth_suffix);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF p_definer THEN
    v_answer := pg_temp.definer_variant(jsonb_build_object(p_key, p_watermark));
  ELSE
    v_answer := public.replication_changes_since(jsonb_build_object(p_key, p_watermark));
  END IF;
  EXECUTE 'RESET ROLE';
  RETURN coalesce(v_answer -> 'changed' ->> p_key, 'missing');
END;
$f$;

DO $$
BEGIN
  -- V1 / V2 / M1: T well before the print.
  PERFORM pg_temp.expect_eq(pg_temp.ask('021', 'paperwork_prints', '2029-12-31T00:00:00.000Z'),
    'true', 'V1 secretary: a readable print moved after T');
  PERFORM pg_temp.expect_eq(pg_temp.ask('022', 'paperwork_prints', '2029-12-31T00:00:00.000Z'),
    'false', 'V2 outsider: a print they cannot read gives no signal');
  PERFORM pg_temp.expect_eq(
    pg_temp.ask('022', 'paperwork_prints', '2029-12-31T00:00:00.000Z', true),
    'true', 'M1 a definer variant would leak the hidden print (V2 can fail)');

  -- V3: T after the print.
  PERFORM pg_temp.expect_eq(pg_temp.ask('021', 'paperwork_prints', '2030-06-01T00:00:00.000Z'),
    'false', 'V3 secretary: nothing moved after T');

  -- V4: the print sits at .0005 s, inside the watermark's own millisecond.
  PERFORM pg_temp.expect_eq(pg_temp.ask('021', 'paperwork_prints', '2030-01-01T00:00:00.000Z'),
    'false', 'V4 a row in the watermark''s own millisecond is not newer');
  PERFORM pg_temp.set_print_updated_at('2030-01-01 00:00:00.001+00');
  PERFORM pg_temp.expect_eq(pg_temp.ask('021', 'paperwork_prints', '2030-01-01T00:00:00.000Z'),
    'true', 'V4 a row one millisecond after the watermark is newer');
END;
$$;

-- R1: per role, a readable row moving answers true and an unreadable one answers false.
CREATE FUNCTION pg_temp.role_case(p_auth text, p_table text, p_row text, p_expect text,
                                  p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  v_direct boolean;
BEGIN
  PERFORM pg_temp.stamp(p_table, p_row, '2030-01-01');
  PERFORM pg_temp.act_as(p_auth);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE id = $1)', p_table)
    INTO v_direct USING pg_temp.fid(p_row);
  EXECUTE 'RESET ROLE';
  -- The fixture must mean what the label says: the role's own read agrees.
  PERFORM pg_temp.expect_eq(v_direct::text, p_expect, p_label || ' (fixture: the role''s own read)');
  PERFORM pg_temp.expect_eq(pg_temp.ask(p_auth, p_table, '2029-12-31T00:00:00.000Z'), p_expect,
    p_label);
  PERFORM pg_temp.stamp(p_table, p_row, '2000-01-01');
END;
$f$;

SELECT pg_temp.role_case('023', 'judge_assignments', '601', 'true',
  'R1 judge: their own assignment moved');
SELECT pg_temp.role_case('023', 'judge_assignments', '602', 'false',
  'R1 judge: another show''s draft assignment moved, no signal');
SELECT pg_temp.role_case('025', 'armbands', '701', 'true',
  'R1 steward: an armband of their show moved');
SELECT pg_temp.role_case('025', 'armbands', '702', 'false',
  'R1 steward: an armband of another draft show moved, no signal');
SELECT pg_temp.role_case('026', 'waitlist_entries', '801', 'true',
  'R1 exhibitor: their own waitlist row moved');
SELECT pg_temp.role_case('026', 'waitlist_entries', '802', 'false',
  'R1 exhibitor: another exhibitor''s waitlist row moved, no signal');

-- R2: anon is refused outright.
DO $$
BEGIN
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.replication_changes_since('{"dogs": "2000-01-01T00:00:00.000Z"}'::jsonb);
    RESET ROLE;
    RAISE EXCEPTION 'FAIL R2 anon called replication_changes_since';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    RAISE NOTICE 'PASS R2 anon cannot call it (42501)';
  END;
END;
$$;

-- V5: parity with the caller's own RLS-filtered EXISTS, for every key.
DO $$
DECLARE
  v_key text;
  v_caller text;
  v_mark text;
  v_direct boolean;
BEGIN
  FOREACH v_caller IN ARRAY ARRAY['021', '022', '023', '025', '026'] LOOP
    FOREACH v_mark IN ARRAY ARRAY['2000-01-01T00:00:00.000Z', '2100-01-01T00:00:00.000Z'] LOOP
      FOREACH v_key IN ARRAY ARRAY[
        'shows', 'trials', 'classes', 'dogs', 'dog_registrations', 'clubs',
        'judge_assignments', 'armbands', 'waitlist_entries', 'paperwork_prints'
      ] LOOP
        PERFORM pg_temp.act_as(v_caller);
        EXECUTE 'SET LOCAL ROLE authenticated';
        EXECUTE format(
          'SELECT EXISTS (SELECT 1 FROM public.%I WHERE updated_at >= '
          || 'date_trunc(''milliseconds'', %L::timestamptz) + interval ''1 millisecond'')',
          v_key, v_mark)
          INTO v_direct;
        EXECUTE 'RESET ROLE';
        IF pg_temp.ask(v_caller, v_key, v_mark) IS DISTINCT FROM v_direct::text THEN
          RAISE EXCEPTION 'FAIL V5 % as % at %: function disagrees with the caller''s own read',
            v_key, v_caller, v_mark;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'PASS V5 every key matches the caller''s own RLS-filtered read';
END;
$$;

-- V6: input hygiene, as the secretary.
DO $$
DECLARE
  v_answer jsonb;
BEGIN
  PERFORM pg_temp.act_as('021');
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_answer := public.replication_changes_since(jsonb_build_object(
    'entries', '2100-01-01T00:00:00.000Z',
    'not_a_table', '2100-01-01T00:00:00.000Z',
    'dogs', NULL,
    'clubs', 42,
    'shows', 'yesterday-ish',
    'trials', 'infinity',
    'classes', '2100-01-01T00:00:00.000Z'));
  PERFORM pg_temp.expect_eq(
    (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(v_answer -> 'changed') k),
    'classes,clubs,dogs,shows,trials', 'V6 unknown keys are left out');
  PERFORM pg_temp.expect_eq(
    (v_answer -> 'changed' ->> 'dogs') || (v_answer -> 'changed' ->> 'clubs')
      || (v_answer -> 'changed' ->> 'shows') || (v_answer -> 'changed' ->> 'trials'),
    'truetruetruetrue', 'V6 null, non-string, unparsable and infinite watermarks answer true');
  PERFORM pg_temp.expect_eq(v_answer -> 'changed' ->> 'classes', 'false',
    'V6 a valid watermark in the future answers false');
  PERFORM pg_temp.expect_eq((v_answer ->> 'server_now' IS NOT NULL)::text, 'true',
    'V6 server_now is set');
  PERFORM pg_temp.expect_eq(public.replication_changes_since('[1, 2]'::jsonb)::text,
    jsonb_build_object('server_now', now(), 'changed', '{}'::jsonb)::text,
    'V6 a non-object argument answers an empty map');
  PERFORM pg_temp.expect_eq(public.replication_changes_since(NULL)::text,
    jsonb_build_object('server_now', now(), 'changed', '{}'::jsonb)::text,
    'V6 a NULL argument answers an empty map');
  EXECUTE 'RESET ROLE';
END;
$$;

ROLLBACK;
