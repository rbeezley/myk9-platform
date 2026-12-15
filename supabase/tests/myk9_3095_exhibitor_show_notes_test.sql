-- MYK9-3095 (migration 20261215214700): an exhibitor's note to the show secretary.
--
-- One club with a secretary and a club admin; exhibitor A and exhibitor B; a stranger signed in with no person
-- record. Show S1 belongs to the club; show S2 to another club.
--
-- N1 wiring: anon has no table privilege and cannot execute the save; authenticated cannot write the table directly
-- N2 save: A saves a note (trimmed); saving again replaces it (one row); over 500 characters is refused (22023);
--    a missing show is refused (22023); a caller with no person record is refused (42501)
-- N3 reads: A reads their own note; the secretary and the club admin of S1 read it; exhibitor B and the stranger
--    read nothing; the secretary of S1 cannot read a note left for another club's show S2
-- N4 a blank save removes the note
-- N5 a direct INSERT or UPDATE by an exhibitor is refused (no table privilege)
-- N6 the person merge map lists person_id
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
  SELECT ('00000000-0000-0000-0000-000003095' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.as_user(p_suffix text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', pg_temp.id(p_suffix)::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', pg_temp.id(p_suffix), 'role', 'authenticated')::text, true);
END;
$f$;

-- How many notes the signed-in caller can read for a show.
CREATE FUNCTION pg_temp.visible(p_show text)
RETURNS text LANGUAGE sql AS $f$
  SELECT count(*)::text FROM public.show_exhibitor_notes WHERE show_id = pg_temp.id(p_show)
$f$;

GRANT EXECUTE ON FUNCTION pg_temp.expect_eq(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.expect_sqlstate(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(text) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.visible(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3095 Test Club', now()),
       (pg_temp.id('022'), 'MYK9-3095 Other Club', now());
UPDATE public.clubs SET is_demo = true WHERE id IN (pg_temp.id('021'), pg_temp.id('022'));

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Ann', 'ExhibitorA3095', 'myk9-3095-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'Secretary3095', 'myk9-3095-secretary@example.test'),
       (pg_temp.id('015'), 'Alex', 'ClubAdmin3095', 'myk9-3095-clubadmin@example.test'),
       (pg_temp.id('017'), 'Bea', 'ExhibitorB3095', 'myk9-3095-b@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.id(v.s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES ('012', 'myk9-3095-a@example.test'),
             ('014', 'myk9-3095-secretary@example.test'),
             ('016', 'myk9-3095-clubadmin@example.test'),
             ('018', 'myk9-3095-b@example.test'),
             ('019', 'myk9-3095-stranger@example.test')) AS v(s, email);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');
UPDATE public.people SET auth_user_id = pg_temp.id('016') WHERE id = pg_temp.id('015');
UPDATE public.people SET auth_user_id = pg_temp.id('018') WHERE id = pg_temp.id('017');
-- The stranger (019) has a sign-in and no person record.
DELETE FROM public.people WHERE auth_user_id = pg_temp.id('019');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r WHERE r.name = 'secretary';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('015'), r.id, pg_temp.id('021'), true, pg_temp.id('016')
FROM public.roles r WHERE r.name = 'club_admin';

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       v.club, 'published',
       (today - 5)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3095 Note Show', pg_temp.id('021')),
             (pg_temp.id('102'), 'MYK9-3095 Other Club Show', pg_temp.id('022'))) AS v(id, name, club);

-- ---------------------------------------------------------------------------
-- N1 wiring
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_eq(
  has_table_privilege('anon', 'public.show_exhibitor_notes', 'SELECT,INSERT,UPDATE,DELETE')::text,
  'false', 'N1a anon has no privilege on show_exhibitor_notes');
SELECT pg_temp.expect_eq(
  has_table_privilege('authenticated', 'public.show_exhibitor_notes', 'INSERT,UPDATE,DELETE,TRUNCATE')::text,
  'false', 'N1b authenticated cannot write show_exhibitor_notes directly');
SELECT pg_temp.expect_eq(
  has_function_privilege('anon', 'public.set_show_exhibitor_note(uuid, text)', 'EXECUTE')::text,
  'false', 'N1c anon cannot execute set_show_exhibitor_note');
SELECT pg_temp.expect_eq(
  (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'public.show_exhibitor_notes'::regclass)::text,
  'true', 'N1d row level security is forced');

-- ---------------------------------------------------------------------------
-- N2 save
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_eq(
  public.set_show_exhibitor_note(pg_temp.id('101'), '  Arriving late on Saturday  '),
  'Arriving late on Saturday', 'N2a the exhibitor saves a trimmed note');
SELECT pg_temp.expect_eq(
  public.set_show_exhibitor_note(pg_temp.id('101'), 'Please run my dog first'),
  'Please run my dog first', 'N2b saving again replaces the note');
SELECT pg_temp.expect_eq(pg_temp.visible('101'), '1', 'N2c one note per exhibitor per show');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.set_show_exhibitor_note(%L, %L)$q$, pg_temp.id('101'), repeat('x', 501)),
  '22023', 'N2d a note over 500 characters is refused');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.set_show_exhibitor_note(%L, 'Hi')$q$, pg_temp.id('199')),
  '22023', 'N2e a show that does not exist is refused');
SELECT pg_temp.expect_eq(
  public.set_show_exhibitor_note(pg_temp.id('102'), 'Note for the other club'),
  'Note for the other club', 'N2f the exhibitor leaves a note at another club''s show');
SELECT pg_temp.as_user('019');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.set_show_exhibitor_note(%L, 'Hi')$q$, pg_temp.id('101')),
  '42501', 'N2g a sign-in with no person record cannot leave a note');

-- ---------------------------------------------------------------------------
-- N3 reads
-- ---------------------------------------------------------------------------
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_eq(
  (SELECT note FROM public.show_exhibitor_notes WHERE show_id = pg_temp.id('101')),
  'Please run my dog first', 'N3a the exhibitor reads their own note');
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_eq(
  (SELECT note FROM public.show_exhibitor_notes WHERE show_id = pg_temp.id('101') AND person_id = pg_temp.id('011')),
  'Please run my dog first', 'N3b the show''s secretary reads it');
SELECT pg_temp.expect_eq(pg_temp.visible('102'), '0', 'N3c the secretary cannot read another club''s show''s notes');
SELECT pg_temp.as_user('016');
SELECT pg_temp.expect_eq(pg_temp.visible('101'), '1', 'N3d the club admin reads it');
SELECT pg_temp.as_user('018');
SELECT pg_temp.expect_eq(pg_temp.visible('101'), '0', 'N3e another exhibitor reads nothing');
SELECT pg_temp.as_user('019');
SELECT pg_temp.expect_eq(pg_temp.visible('101'), '0', 'N3f a stranger reads nothing');

-- ---------------------------------------------------------------------------
-- N4 a blank save removes the note
-- ---------------------------------------------------------------------------
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_eq(
  public.set_show_exhibitor_note(pg_temp.id('101'), '   '), NULL, 'N4a a blank save returns NULL');
SELECT pg_temp.expect_eq(pg_temp.visible('101'), '0', 'N4b and removes the note');

-- ---------------------------------------------------------------------------
-- N5 no direct writes
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.show_exhibitor_notes (show_id, person_id, note) VALUES (%L, %L, 'x')$q$,
         pg_temp.id('101'), pg_temp.id('011')),
  '42501', 'N5a an exhibitor cannot insert a note directly');
SELECT pg_temp.expect_sqlstate(
  $q$UPDATE public.show_exhibitor_notes SET note = 'changed'$q$,
  '42501', 'N5b an exhibitor cannot update a note directly');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- N6 person merge
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_eq(
  (SELECT rule FROM private.person_merge_column_map
    WHERE table_name = 'show_exhibitor_notes' AND column_name = 'person_id'),
  'moves', 'N6 person_id follows a person merge');

ROLLBACK;
