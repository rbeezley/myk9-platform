-- MYK9-3832 (migration 20261231021300): who accepted a registry's entry agreement, when, and which wording.
--
-- A1  wiring: anon has no privilege and cannot execute; authenticated cannot write the table
-- A2  online: the current wording for her own dog records one row with her as signer; a retry adds none; changed
--     wording is refused (55000, entry_agreement_changed); another person's dog is refused (42501); a co-owner may
--     accept
-- A3  paper: an exhibitor cannot record one (42501); the secretary's row carries the owner as signer and the
--     secretary as recorder, and never reads as online
-- A4  reads: the exhibitor is refused; a hidden signer is not named and a write cannot probe the directory; the secretary gets the wording kept, even after the agreement is edited
-- A5  a row never changes except its signer (a person merge)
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

CREATE FUNCTION pg_temp.expect_sqlstate(p_sql text, p_state text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN
      RAISE EXCEPTION 'FAIL %: SQLSTATE % (%), expected %', p_label, SQLSTATE, SQLERRM, p_state;
    END IF;
    RAISE NOTICE 'PASS % (%)', p_label, p_state;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL %: succeeded, expected SQLSTATE %', p_label, p_state;
END;
$f$;

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003832' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.as_user(p_suffix text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.id(p_suffix)::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', pg_temp.id(p_suffix), 'role', 'authenticated')::text, true);
END;
$f$;

GRANT EXECUTE ON FUNCTION pg_temp.expect_eq(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.expect_sqlstate(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO authenticated;

INSERT INTO public.clubs (id, name, authorized_at) VALUES (pg_temp.id('021'), 'MYK9-3832 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Owner3832', 'myk9-3832-owner@example.test'),
       (pg_temp.id('013'), 'Sam', 'Secretary3832', 'myk9-3832-secretary@example.test'),
       (pg_temp.id('015'), 'Cory', 'CoOwner3832', 'myk9-3832-coowner@example.test'),
       (pg_temp.id('017'), 'Jo', 'Other3832', 'myk9-3832-other@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.id(v.s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES ('012', 'myk9-3832-owner@example.test'),
             ('014', 'myk9-3832-secretary@example.test'),
             ('016', 'myk9-3832-coowner@example.test'),
             ('018', 'myk9-3832-other@example.test')) AS v(s, email);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');
UPDATE public.people SET auth_user_id = pg_temp.id('016') WHERE id = pg_temp.id('015');
UPDATE public.people SET auth_user_id = pg_temp.id('018') WHERE id = pg_temp.id('017');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r WHERE r.name = 'secretary';

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
SELECT pg_temp.id('101'), 'MYK9-3832 Show', 'UKC', now() + interval '30 days', now() + interval '30 days',
       pg_temp.id('021'), 'published';

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id, co_owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3832 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011'), pg_temp.id('015')),
       (pg_temp.id('403'), 'MYK9-3832 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('017'), NULL);

-- The wording is this test's own, so it does not depend on the seeded UKC text.
INSERT INTO public.organization_agreements (organization, agreement_text) VALUES ('UKC', 'Wording one.')
ON CONFLICT (organization) DO UPDATE SET agreement_text = EXCLUDED.agreement_text;

-- A1
SELECT pg_temp.expect_eq(
  has_table_privilege('anon', 'public.entry_agreement_acceptances', 'SELECT,INSERT,UPDATE,DELETE')::text,
  'false', 'A1a anon has no privilege on the table');
SELECT pg_temp.expect_eq(
  has_table_privilege('authenticated', 'public.entry_agreement_acceptances', 'INSERT,UPDATE,DELETE')::text,
  'false', 'A1b authenticated cannot write the table directly');
SELECT pg_temp.expect_eq(
  (has_function_privilege('anon', 'public.record_entry_agreement(uuid, uuid, uuid[], text, text, timestamptz)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.get_show_entry_agreements(uuid, uuid[])', 'EXECUTE'))::text,
  'false', 'A1c anon cannot execute the functions');

SET LOCAL ROLE authenticated;

-- A2 (the first argument is the acceptance id the app picks when the box is ticked)
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_eq(
  public.record_entry_agreement(pg_temp.id('901'), pg_temp.id('101'), ARRAY[pg_temp.id('401')], 'online', 'Wording one.')::text,
  '1', 'A2a the owner accepts the current wording');
SELECT pg_temp.expect_eq(
  public.record_entry_agreement(pg_temp.id('901'), pg_temp.id('101'), ARRAY[pg_temp.id('401')], 'online', 'Wording one.')::text,
  '0', 'A2b a retry of the same acceptance adds no row');
SELECT pg_temp.expect_eq(
  public.record_entry_agreement(pg_temp.id('902'), pg_temp.id('101'), ARRAY[pg_temp.id('401')], 'online', 'Wording one.')::text,
  '1', 'A2b2 a new tick straight after is a new record');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.record_entry_agreement(%L, %L, ARRAY[%L]::uuid[], 'online', 'Old wording.')$q$,
         pg_temp.id('903'), pg_temp.id('101'), pg_temp.id('401')),
  '55000', 'A2c wording that is not current is refused');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.record_entry_agreement(%L, %L, ARRAY[%L]::uuid[], 'online', 'Wording one.')$q$,
         pg_temp.id('904'), pg_temp.id('101'), pg_temp.id('403')),
  '42501', 'A2d another person''s dog is refused');
SELECT pg_temp.as_user('016');
SELECT pg_temp.expect_eq(
  public.record_entry_agreement(pg_temp.id('905'), pg_temp.id('101'), ARRAY[pg_temp.id('401')], 'online', 'Wording one.')::text,
  '1', 'A2e a co-owner may accept');

-- A3
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.record_entry_agreement(%L, %L, ARRAY[%L]::uuid[], 'paper', NULL)$q$,
         pg_temp.id('906'), pg_temp.id('101'), pg_temp.id('401')),
  '42501', 'A3a an exhibitor cannot record a paper form');
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_eq(
  public.record_entry_agreement(
    pg_temp.id('908'), pg_temp.id('101'), ARRAY[pg_temp.id('403')], 'paper', 'Wording one.',
    '2026-01-05 15:00:00+00')::text,
  '1', 'A3c the secretary records a signed paper form');

-- A4
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.get_show_entry_agreements(%L, ARRAY[%L]::uuid[])$q$,
         pg_temp.id('101'), pg_temp.id('401')),
  '42501', 'A4a an exhibitor cannot read the records');
RESET ROLE;
UPDATE public.organization_agreements SET agreement_text = 'Wording two.' WHERE organization = 'UKC';
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_eq(
  (SELECT concat_ws('|', method, agreement_text, signer_name, recorded_by_name)
   FROM public.get_show_entry_agreements(pg_temp.id('101'), ARRAY[pg_temp.id('403')])),
  'paper|Wording one.|Sam Secretary3832',
  'A4b the secretary reads the paper record: who confirmed it, no signer, the wording kept');
SELECT pg_temp.expect_eq(
  (SELECT (accepted_at = '2026-01-05 15:00:00+00')::text
   FROM public.get_show_entry_agreements(pg_temp.id('101'), ARRAY[pg_temp.id('403')])),
  'true', 'A4b2 a paper record keeps the time it was confirmed');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.get_show_entry_agreements(pg_temp.id('101'), ARRAY[pg_temp.id('401')])),
  '3', 'A4c every online acceptance is listed');

-- A secretary of a club myK9Show has not approved learns no name the directory hides (MYK9-3411).
RESET ROLE;
UPDATE public.clubs SET authorized_at = NULL WHERE id = pg_temp.id('021');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_eq(
  (SELECT concat_ws('|', count(*)::text, count(signer_name)::text)
   FROM public.get_show_entry_agreements(pg_temp.id('101'), ARRAY[pg_temp.id('401')])),
  '3|0', 'A4d a hidden signer is not named');
-- Nor can a write probe the directory: a dog id that does not exist is refused exactly like a
-- real dog she cannot reach (MYK9-3918).
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.record_entry_agreement(%L, %L, ARRAY[%L]::uuid[], 'paper', 'Wording two.')$q$,
         pg_temp.id('909'), pg_temp.id('101'), pg_temp.id('499')),
  '42501', 'A4e an unknown dog is refused');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.record_entry_agreement(%L, %L, ARRAY[%L]::uuid[], 'paper', 'Wording two.')$q$,
         pg_temp.id('909'), pg_temp.id('101'), pg_temp.id('401')),
  '42501', 'A4e a real dog she cannot reach is refused the same way');
SELECT pg_temp.expect_eq(
  (SELECT count(signer_person_id)::text FROM public.entry_agreement_acceptances
   WHERE show_id = pg_temp.id('101') AND method = 'paper'),
  '0', 'A4f a paper record names no person');
RESET ROLE;
UPDATE public.clubs SET authorized_at = now() WHERE id = pg_temp.id('021');

-- A5
RESET ROLE;
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.entry_agreement_acceptances SET agreement_text = 'x' WHERE show_id = %L$q$,
         pg_temp.id('101')),
  '55000', 'A5a the wording never changes');
UPDATE public.entry_agreement_acceptances SET signer_person_id = pg_temp.id('015')
WHERE show_id = pg_temp.id('101') AND method = 'online';
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entry_agreement_acceptances
   WHERE show_id = pg_temp.id('101') AND signer_person_id = pg_temp.id('015')),
  '3', 'A5b only the signer may move');

ROLLBACK;
