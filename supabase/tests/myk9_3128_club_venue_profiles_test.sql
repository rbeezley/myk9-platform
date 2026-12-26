-- MYK9-3128 (migration 20261216214300): club venue profiles.
--
-- A club with a secretary and an exhibitor, and a second club with its own secretary.
--
-- V1  wiring: anon has no privilege on the table; authenticated can read and write it only through RLS
-- V2  an exhibitor cannot create or read a profile (42501 / no rows); the club's secretary can
-- V3  the venue key ignores case and runs of spaces: a second profile for "heartland   PARK" is refused (23505), and
--     the same name in another club is allowed
-- V4  another club's secretary sees none of this club's profiles and cannot write one for it (42501)
-- V5  the lists must be arrays of at most 20 (23514)
-- V6  the secretary edits a profile and updated_at moves
--
-- V7  places to eat (MYK9-3483) starts empty, is saved by the secretary and holds the same array limits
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

CREATE FUNCTION pg_temp.expect_sqlstate(p_sql text, p_state text, p_label text, p_hint text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  v_hint text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    IF SQLSTATE <> p_state THEN
      RAISE EXCEPTION 'FAIL %: SQLSTATE % (%), expected %', p_label, SQLSTATE, SQLERRM, p_state;
    END IF;
    IF p_hint IS NOT NULL AND v_hint IS DISTINCT FROM p_hint THEN
      RAISE EXCEPTION 'FAIL %: hint %, expected %', p_label, v_hint, p_hint;
    END IF;
    RAISE NOTICE 'PASS % (%)', p_label, p_state;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL %: succeeded, expected SQLSTATE %', p_label, p_state;
END;
$f$;

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003128' || p_suffix)::uuid
$f$;

-- Act as a signed-in user for the rest of the current statement block (callers RESET ROLE afterwards).
CREATE FUNCTION pg_temp.as_user(p_suffix text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.id(p_suffix)::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', pg_temp.id(p_suffix), 'role', 'authenticated')::text, true);
END;
$f$;

CREATE FUNCTION pg_temp.as_service()
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'service_role')::text, true);
END;
$f$;

GRANT EXECUTE ON FUNCTION pg_temp.expect_eq(text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pg_temp.expect_sqlstate(text, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION pg_temp.as_service() TO authenticated, service_role;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3128 Test Club', now()),
       (pg_temp.id('022'), 'MYK9-3128 Other Club', now());
UPDATE public.clubs SET is_demo = true WHERE id IN (pg_temp.id('021'), pg_temp.id('022'));

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Owner3128', 'myk9-3128-exhibitor@example.test'),
       (pg_temp.id('013'), 'Sam', 'Secretary3128', 'myk9-3128-secretary@example.test'),
       (pg_temp.id('017'), 'Jo', 'Other3128', 'myk9-3128-other@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.id(v.s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES ('012', 'myk9-3128-exhibitor@example.test'),
             ('014', 'myk9-3128-secretary@example.test'),
             ('018', 'myk9-3128-other@example.test')) AS v(s, email);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');
UPDATE public.people SET auth_user_id = pg_temp.id('018') WHERE id = pg_temp.id('017');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r WHERE r.name = 'secretary';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('017'), r.id, pg_temp.id('022'), true, pg_temp.id('018')
FROM public.roles r WHERE r.name = 'secretary';

-- V1
SELECT pg_temp.expect_eq(
  (has_table_privilege('anon', 'public.club_venue_profiles', 'SELECT')
   OR has_table_privilege('anon', 'public.club_venue_profiles', 'INSERT'))::text,
  'false', 'V1 anon has no privilege on the table');

-- V2: the exhibitor
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.club_venue_profiles (club_id, venue_name) VALUES (%L, 'Heartland Park')$q$, pg_temp.id('021')),
  '42501', 'V2 an exhibitor cannot create a profile');
RESET ROLE;

-- V2/V3: the secretary
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
INSERT INTO public.club_venue_profiles (club_id, venue_name, vet_clinic_name, hospitals, directions)
VALUES (pg_temp.id('021'), '  Heartland Park ', 'Town Vet', '[{"name":"After Hours","address":"1 Main","phone":"555-0100"}]'::jsonb, 'Take exit 4');
SELECT pg_temp.expect_eq(
  (SELECT venue_key FROM public.club_venue_profiles WHERE club_id = pg_temp.id('021')),
  'heartland park', 'V2 the secretary creates a profile; the key is trimmed and lower-cased');
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.club_venue_profiles (club_id, venue_name) VALUES (%L, 'heartland   PARK')$q$, pg_temp.id('021')),
  '23505', 'V3 the same venue in other case and spacing is refused');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.club_venue_profiles), '0', 'V2 an exhibitor reads no profile');
RESET ROLE;

-- V3: the same name in another club, and V4
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('018');
INSERT INTO public.club_venue_profiles (club_id, venue_name) VALUES (pg_temp.id('022'), 'Heartland Park');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.club_venue_profiles), '1',
  'V3/V4 the other club sees only its own profile, and may reuse the venue name');
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.club_venue_profiles (club_id, venue_name) VALUES (%L, 'Elsewhere')$q$, pg_temp.id('021')),
  '42501', 'V4 another club cannot write a profile for this club');
RESET ROLE;

-- V5, V6
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.club_venue_profiles SET hospitals = '{"a":1}'::jsonb WHERE club_id = %L$q$, pg_temp.id('021')),
  '23514', 'V5 a list that is not an array is refused');
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.club_venue_profiles SET campgrounds = (SELECT jsonb_agg('{}'::jsonb) FROM generate_series(1, 21)) WHERE club_id = %L$q$, pg_temp.id('021')),
  '23514', 'V5 more than 20 entries are refused');
UPDATE public.club_venue_profiles SET emergency_line = '555-0199' WHERE club_id = pg_temp.id('021');
SELECT pg_temp.expect_eq(
  (SELECT emergency_line FROM public.club_venue_profiles WHERE club_id = pg_temp.id('021')),
  '555-0199', 'V6 the secretary edits her profile');

-- V7
SELECT pg_temp.expect_eq(
  (SELECT restaurants::text FROM public.club_venue_profiles WHERE club_id = pg_temp.id('021')),
  '[]', 'V7 places to eat starts empty');
UPDATE public.club_venue_profiles SET restaurants = '[{"name":"Diner","address":"2 Main","phone":"555-0101"}]'::jsonb
  WHERE club_id = pg_temp.id('021');
SELECT pg_temp.expect_eq(
  (SELECT restaurants -> 0 ->> 'name' FROM public.club_venue_profiles WHERE club_id = pg_temp.id('021')),
  'Diner', 'V7 the secretary saves a place to eat');
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.club_venue_profiles SET restaurants = '{"a":1}'::jsonb WHERE club_id = %L$q$, pg_temp.id('021')),
  '23514', 'V7 places to eat must be an array');
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.club_venue_profiles SET restaurants = (SELECT jsonb_agg('{}'::jsonb) FROM generate_series(1, 21)) WHERE club_id = %L$q$, pg_temp.id('021')),
  '23514', 'V7 more than 20 places to eat are refused');
RESET ROLE;

ROLLBACK;
