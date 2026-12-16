-- MYK9-3064 (migration 20261215042300): club waivers.
--
-- One club with a secretary, a club admin (not the secretary) and an exhibitor who owns dogs 401 and 402; a second
-- exhibitor owns dog 403. One published show S1 with a trial and a class, and a second club's waiver.
--
-- W1  wiring: anon has no table privilege and cannot execute the functions; authenticated cannot write any table
-- W2  library: an exhibitor cannot save a waiver (42501); the secretary creates version 1; saving the same text
--     adds no version; an edit adds version 2; an edit written from an older version, or naming none, is refused
--     (40001, club_waiver_changed); a version row can never be updated, even by the owner (55000)
-- W3  the switch: private.club_waivers_available() is on (20261216154300); with it off (replaced inside this
--     transaction only) set_show_waivers refuses to require a waiver (55000) and clearing is still allowed
-- W4  set_show_waivers: an exhibitor is refused (42501); another club's waiver is refused (22023)
-- W5  get_show_waivers gives an exhibitor the CURRENT version only
-- W6  online acceptance: a stale version is refused (55000, waiver_changed: never record unseen text); a dog the
--     caller does not own is refused (42501); the current version for two dogs records two rows with the caller as
--     signer; recording again is idempotent
-- W7  paper acceptance: an exhibitor cannot record one (42501); the secretary records the OLD version (what her
--     device showed) for dog 403: the signer is the person the desk names, recorded_by is the secretary
-- W8  reads: the exhibitor and the club admin see no acceptance; the secretary sees all three, and can still read the
--     version-1 text behind an acceptance after the waiver moved to version 2
-- W9  entries: a signed-in caller cannot file a new entry for a dog with no acceptance (23514, waiver_required);
--     with an acceptance the entry is filed; the service role is never refused (card fulfilment);
--     a moved entry and an upsert of an existing entry pass; a show with no waivers is untouched
-- W10 an acceptance never changes except its signer (a person merge)
-- W12 Codex PR 5280: a move from another dog's entry, an upsert that swaps the dog, and a restore are checked;
--     a stranger's direct insert meets the entries policy (42501), never a waiver answer; a paper waiver naming no
--     signer is refused (22023), an online one naming someone else 42501; every acceptance keeps its own version, method, signer and recorder (a second
--     staff member's paper copy and a new owner's acceptance are new rows; a genuine retry adds none, even after the
--     dog's owner changed between an offline paper copy and its replay, or the signer was merged into another person)
-- W13 card checkout: cart_waivers_missing names only new lines' uncovered dogs, service role only
-- W14 wait list: a request needs the dog's acceptances, like an entry (owner, co-owner and managers checked)
-- W15 typed-name signature: required online, stored trimmed, part of the identity, immutable
-- W11 retiring keeps existing requirements and blocks adding the waiver to another show
-- W16 get_club_waiver_library (PR 3b-2, the show's settings card): an exhibitor is refused; the secretary gets her
--     club's waivers only, with the current version, who changed it, the open shows requiring it and a COUNT of the
--     entries left on that version (never a name, dog or signature); a show that requires nothing says so
-- W17 the secretary's view of the copies on file: get_show_waiver_acceptances lists every acceptance with its own
--     version, the current version, method, signer and recorder; get_waiver_acceptance_text returns the exact old
--     text; the exhibitor and the club admin are refused both (42501)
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
  SELECT ('00000000-0000-0000-0000-000003064' || p_suffix)::uuid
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

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3064 Test Club', now()),
       (pg_temp.id('022'), 'MYK9-3064 Other Club', now());
UPDATE public.clubs SET is_demo = true WHERE id IN (pg_temp.id('021'), pg_temp.id('022'));

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Owner3064', 'myk9-3064-exhibitor@example.test'),
       (pg_temp.id('013'), 'Sam', 'Secretary3064', 'myk9-3064-secretary@example.test'),
       (pg_temp.id('015'), 'Alex', 'ClubAdmin3064', 'myk9-3064-clubadmin@example.test'),
       (pg_temp.id('017'), 'Jo', 'Other3064', 'myk9-3064-other@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.id(v.s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES ('012', 'myk9-3064-exhibitor@example.test'),
             ('014', 'myk9-3064-secretary@example.test'),
             ('016', 'myk9-3064-clubadmin@example.test'),
             ('018', 'myk9-3064-other@example.test')) AS v(s, email);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');
UPDATE public.people SET auth_user_id = pg_temp.id('016') WHERE id = pg_temp.id('015');
UPDATE public.people SET auth_user_id = pg_temp.id('018') WHERE id = pg_temp.id('017');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r WHERE r.name = 'secretary';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('015'), r.id, pg_temp.id('021'), true, pg_temp.id('016')
FROM public.roles r WHERE r.name = 'club_admin';

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 5)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3064 Waiver Show'),
             (pg_temp.id('102'), 'MYK9-3064 No Waiver Show')) AS v(id, name);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-3064 Trial', (now() AT TIME ZONE 'UTC')::date + 30,
        'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('202'), pg_temp.id('102'), 'MYK9-3064 Trial 2', (now() AT TIME ZONE 'UTC')::date + 30,
        'AKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries)
VALUES (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 20),
       (pg_temp.id('302'), pg_temp.id('201'), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, 20),
       (pg_temp.id('303'), pg_temp.id('202'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 20);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3064 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3064 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3064 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('017')),
       (pg_temp.id('404'), 'MYK9-3064 Dog 4', 'Cuatro', 'Beagle', 'active', pg_temp.id('017'));

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('405'), 'MYK9-3064 Dog 5', 'Cinco', 'Beagle', 'active', NULL);

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT pg_temp.id(s), 'AKC', 'SR3064' || s, true FROM unnest(ARRAY['401', '402', '403', '404']) AS s;

-- ---------------------------------------------------------------------------
-- W1 wiring
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_eq(
  (SELECT bool_or(has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE'))
   FROM unnest(ARRAY['club_waivers', 'club_waiver_versions', 'show_waivers', 'waiver_acceptances']) AS t)::text,
  'false', 'W1a anon has no privilege on any waiver table');
SELECT pg_temp.expect_eq(
  (SELECT bool_or(has_table_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,DELETE'))
   FROM unnest(ARRAY['club_waivers', 'club_waiver_versions', 'show_waivers', 'waiver_acceptances']) AS t)::text,
  'false', 'W1b authenticated cannot write any waiver table directly');
SELECT pg_temp.expect_eq(
  (has_function_privilege('anon', 'public.save_club_waiver(uuid, uuid, text, text, uuid)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.set_show_waivers(uuid, uuid[])', 'EXECUTE')
   OR has_function_privilege('anon', 'public.get_show_waivers(uuid)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.record_waiver_acceptances(uuid, uuid[], uuid[], text, uuid, text)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.retire_club_waiver(uuid)', 'EXECUTE'))::text,
  'false', 'W1c anon cannot execute the waiver functions');

-- ---------------------------------------------------------------------------
-- W2 library
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.save_club_waiver(%L, NULL, 'Release', 'Text')$q$, pg_temp.id('021')), '42501',
  'W2a an exhibitor cannot save a club waiver');

SELECT pg_temp.as_user('014');
SELECT set_config('myk9.w1',
  public.save_club_waiver(pg_temp.id('021'), NULL, 'Release of liability', 'Version one text.')::text, true);
SELECT pg_temp.expect_eq((current_setting('myk9.w1')::jsonb->>'version'), '1', 'W2b the secretary creates version 1');
SELECT pg_temp.expect_eq(
  (public.save_club_waiver(pg_temp.id('021'), (current_setting('myk9.w1')::jsonb->>'waiver_id')::uuid,
                           ' Release of liability ', 'Version one text.',
                           (current_setting('myk9.w1')::jsonb->>'version_id')::uuid)->>'created_new_version'),
  'false', 'W2c saving the same text adds no version');
SELECT set_config('myk9.w2',
  public.save_club_waiver(pg_temp.id('021'), (current_setting('myk9.w1')::jsonb->>'waiver_id')::uuid,
                          'Release of liability', 'Version two text.',
                          (current_setting('myk9.w1')::jsonb->>'version_id')::uuid)::text, true);
SELECT pg_temp.expect_eq((current_setting('myk9.w2')::jsonb->>'version'), '2', 'W2d an edit adds version 2');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.save_club_waiver(%L, %L, 'Release of liability', 'Stale edit.', %L)$q$,
         pg_temp.id('021'), current_setting('myk9.w1')::jsonb->>'waiver_id',
         current_setting('myk9.w1')::jsonb->>'version_id'),
  '40001', 'W2d2 an edit written from version 1 after version 2 was saved is refused', 'club_waiver_changed');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT public.save_club_waiver(%L, %L, 'Release of liability', 'No base.')$q$,
         pg_temp.id('021'), current_setting('myk9.w1')::jsonb->>'waiver_id'),
  '40001', 'W2d3 an edit that names no base version is refused', 'club_waiver_changed');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.club_waiver_versions
   WHERE waiver_id = (current_setting('myk9.w1')::jsonb->>'waiver_id')::uuid)::text,
  '2', 'W2e the secretary reads both versions in the library');
RESET ROLE;

SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.club_waiver_versions SET body = 'changed' WHERE id = %L$q$,
         current_setting('myk9.w1')::jsonb->>'version_id'),
  '55000', 'W2f a version row is never updated, even by the owner', 'waiver_version_immutable');

-- A second club's waiver, for W4.
INSERT INTO public.club_waivers (id, club_id) VALUES (pg_temp.id('801'), pg_temp.id('022'));
INSERT INTO public.club_waiver_versions (waiver_id, version, title, body)
VALUES (pg_temp.id('801'), 1, 'Other club waiver', 'Other text.');

-- ---------------------------------------------------------------------------
-- W3 the switch is on; turned off, it refuses to require a waiver
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_eq(private.club_waivers_available()::text, 'true', 'W3 club waivers are available to clubs');

CREATE OR REPLACE FUNCTION private.club_waivers_available()
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT false; $$;

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.set_show_waivers(%L, ARRAY[%L]::uuid[])', pg_temp.id('101'),
         current_setting('myk9.w1')::jsonb->>'waiver_id'),
  '55000', 'W3a requiring a waiver is refused while the feature is unavailable', 'club_waivers_unavailable');
SELECT pg_temp.expect_eq(public.set_show_waivers(pg_temp.id('101'), '{}'::uuid[])::text, '0',
  'W3b clearing is always allowed');
RESET ROLE;

CREATE OR REPLACE FUNCTION private.club_waivers_available()
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT true; $$;

-- ---------------------------------------------------------------------------
-- W4 set_show_waivers
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.set_show_waivers(%L, ARRAY[%L]::uuid[])', pg_temp.id('101'),
         current_setting('myk9.w1')::jsonb->>'waiver_id'),
  '42501', 'W4a an exhibitor cannot require a waiver');
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.set_show_waivers(%L, ARRAY[%L]::uuid[])', pg_temp.id('101'), pg_temp.id('801')),
  '22023', 'W4b another club''s waiver is refused');
SELECT pg_temp.expect_eq(
  public.set_show_waivers(pg_temp.id('101'), ARRAY[(current_setting('myk9.w1')::jsonb->>'waiver_id')::uuid])::text,
  '1', 'W4c the secretary requires the waiver at S1');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- W5 get_show_waivers
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_eq(
  (SELECT string_agg(version::text || ':' || body, ',') FROM public.get_show_waivers(pg_temp.id('101'))),
  '2:Version two text.', 'W5a an exhibitor gets the current version only');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.get_show_waivers(pg_temp.id('102')))::text,
  '0', 'W5b a show with no waivers returns none');

-- ---------------------------------------------------------------------------
-- W6 online acceptance
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'online', NULL, 'Pat Owner')$q$,
         pg_temp.id('101'), pg_temp.id('401'), current_setting('myk9.w1')::jsonb->>'version_id'),
  '55000', 'W6a a stale version is refused: never record text the exhibitor did not see', 'waiver_changed');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'online', NULL, 'Pat Owner')$q$,
         pg_temp.id('101'), pg_temp.id('403'), current_setting('myk9.w2')::jsonb->>'version_id'),
  '42501', 'W6b a dog the caller does not own is refused');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.record_waiver_acceptances(
     pg_temp.id('101'), ARRAY[pg_temp.id('401'), pg_temp.id('402')],
     ARRAY[(current_setting('myk9.w2')::jsonb->>'version_id')::uuid], 'online', NULL, 'Pat Owner'))::text,
  '2', 'W6c one checkout records one acceptance per dog');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.record_waiver_acceptances(
     pg_temp.id('101'), ARRAY[pg_temp.id('401'), pg_temp.id('402')],
     ARRAY[(current_setting('myk9.w2')::jsonb->>'version_id')::uuid], 'online', NULL, 'Pat Owner'))::text,
  '2', 'W6d recording again returns the same two acceptances');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.waiver_acceptances WHERE show_id = pg_temp.id('101'))::text,
  '2', 'W6e recording again added no rows');
SELECT pg_temp.expect_eq(
  (SELECT string_agg(DISTINCT signer_person_id::text || '/' || method, ',') FROM public.waiver_acceptances
   WHERE show_id = pg_temp.id('101')),
  pg_temp.id('011')::text || '/online', 'W6f the caller is the signer of an online acceptance');

-- ---------------------------------------------------------------------------
-- W7 paper acceptance
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'paper', %L)$q$,
         pg_temp.id('101'), pg_temp.id('401'), current_setting('myk9.w2')::jsonb->>'version_id', pg_temp.id('011')),
  '42501', 'W7a an exhibitor cannot record a paper waiver');
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.record_waiver_acceptances(
     pg_temp.id('101'), ARRAY[pg_temp.id('403')],
     ARRAY[(current_setting('myk9.w1')::jsonb->>'version_id')::uuid], 'paper', pg_temp.id('017')))::text,
  '1', 'W7b the secretary records the version her device showed (version 1) on paper');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT signer_person_id::text || '/' || recorded_by::text || '/' || method FROM public.waiver_acceptances
   WHERE show_id = pg_temp.id('101') AND dog_id = pg_temp.id('403')),
  pg_temp.id('017')::text || '/' || pg_temp.id('014')::text || '/paper',
  'W7c paper: the person who signed the paper is the signer, the secretary recorded');

-- ---------------------------------------------------------------------------
-- W8 reads: show secretary only
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.waiver_acceptances)::text, '0',
  'W8a the exhibitor reads no acceptance');
SELECT pg_temp.as_user('016');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.waiver_acceptances)::text, '0',
  'W8b a club admin who is not the secretary reads no acceptance');
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.waiver_acceptances WHERE show_id = pg_temp.id('101'))::text, '3',
  'W8c the show secretary reads every acceptance');
SELECT pg_temp.expect_eq(
  (SELECT v.body FROM public.waiver_acceptances a
   JOIN public.club_waiver_versions v ON v.id = a.waiver_version_id
   WHERE a.dog_id = pg_temp.id('403')),
  'Version one text.', 'W8d the secretary reads the exact version-1 text after the waiver moved on');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- W9 entries
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
            VALUES (%L, %L, %L, %L, %L, 'confirmed')$q$,
         pg_temp.id('701'), pg_temp.id('404'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201')),
  '23514', 'W9a a new entry for a dog with no acceptance is refused', 'waiver_required');
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('702'), pg_temp.id('403'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'confirmed');
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('706'), pg_temp.id('404'), pg_temp.id('303'), pg_temp.id('102'), pg_temp.id('202'), 'confirmed');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.entries WHERE id = pg_temp.id('702'))::text,
  '1', 'W9b an entry for a dog with an acceptance is filed');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.entries WHERE id = pg_temp.id('706'))::text,
  '1', 'W9c a show with no waivers is untouched');

-- Card fulfilment runs as the service role after the money is taken: never refused here, still linked.
SET LOCAL ROLE service_role;
SELECT pg_temp.as_service();
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('703'), pg_temp.id('401'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'paid'),
       (pg_temp.id('704'), pg_temp.id('404'), pg_temp.id('302'), pg_temp.id('101'), pg_temp.id('201'), 'paid');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.entries WHERE id IN (pg_temp.id('703'), pg_temp.id('704')))::text,
  '2', 'W9d the service role is never refused (card fulfilment after payment)');

SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, moved_from_entry_id)
VALUES (pg_temp.id('705'), pg_temp.id('404'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'confirmed',
        pg_temp.id('704'));
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('704'), pg_temp.id('404'), pg_temp.id('302'), pg_temp.id('101'), pg_temp.id('201'), 'paid')
ON CONFLICT (id) DO UPDATE SET special_requests = 'upserted';
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.entries WHERE id = pg_temp.id('705'))::text || '/' ||
  (SELECT special_requests FROM public.entries WHERE id = pg_temp.id('704')),
  '1/upserted', 'W9e a moved entry and an upsert of an existing entry are not new entries');

-- ---------------------------------------------------------------------------
-- W10 acceptances never change except the signer
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.waiver_acceptances SET method = 'paper' WHERE dog_id = %L$q$, pg_temp.id('401')),
  '55000', 'W10a an acceptance is never edited', 'waiver_acceptance_immutable');
UPDATE public.waiver_acceptances SET signer_person_id = pg_temp.id('013') WHERE dog_id = pg_temp.id('401');
SELECT pg_temp.expect_eq(
  (SELECT signer_person_id::text FROM public.waiver_acceptances WHERE dog_id = pg_temp.id('401')),
  pg_temp.id('013')::text, 'W10b a person merge may move the signer');

-- ---------------------------------------------------------------------------
-- W11 retire
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT public.retire_club_waiver((current_setting('myk9.w1')::jsonb->>'waiver_id')::uuid);
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.get_show_waivers(pg_temp.id('101')))::text,
  '1', 'W11a retiring keeps the requirement where a show already has it');
SELECT pg_temp.expect_eq(
  public.set_show_waivers(pg_temp.id('101'), ARRAY[(current_setting('myk9.w1')::jsonb->>'waiver_id')::uuid])::text,
  '1', 'W11b the show may keep the retired waiver it already requires');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.set_show_waivers(%L, ARRAY[%L]::uuid[])', pg_temp.id('102'),
         current_setting('myk9.w1')::jsonb->>'waiver_id'),
  '22023', 'W11c a retired waiver is not added to another show');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- W12 Codex PR 5280 round 1
-- ---------------------------------------------------------------------------
-- 702 is dog 403 (covered) at S1; 703 is dog 401 (covered); 704 is dog 404 (not covered).
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, moved_from_entry_id)
            VALUES (%L, %L, %L, %L, %L, 'confirmed', %L)$q$,
         pg_temp.id('711'), pg_temp.id('404'), pg_temp.id('302'), pg_temp.id('101'), pg_temp.id('201'),
         pg_temp.id('702')),
  '23514', 'W12a a move from ANOTHER dog''s entry is checked like a new entry', 'waiver_required');
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
            VALUES (%L, %L, %L, %L, %L, 'confirmed')
            ON CONFLICT (id) DO UPDATE SET dog_id = EXCLUDED.dog_id$q$,
         pg_temp.id('702'), pg_temp.id('404'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201')),
  '23514', 'W12b an upsert that swaps in an uncovered dog is refused', 'waiver_required');
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.entries SET dog_id = %L WHERE id = %L$q$, pg_temp.id('404'), pg_temp.id('703')),
  '23514', 'W12c an update that swaps in an uncovered dog is refused', 'waiver_required');
RESET ROLE;
UPDATE public.entries SET deleted_at = now() WHERE id = pg_temp.id('704');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.entries SET deleted_at = NULL WHERE id = %L$q$, pg_temp.id('704')),
  '23514', 'W12d restoring an uncovered entry is refused', 'waiver_required');

-- A stranger (owns no dog here, manages nothing) gets the entries policy's answer, not the waiver's.
SELECT pg_temp.as_user('018');
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
            VALUES (%L, %L, %L, %L, %L, 'confirmed')$q$,
         pg_temp.id('712'), pg_temp.id('402'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201')),
  '42501', 'W12e a stranger''s direct insert never learns whether a dog has a waiver');

SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'paper')$q$,
         pg_temp.id('101'), pg_temp.id('405'), current_setting('myk9.w2')::jsonb->>'version_id'),
  '22023', 'W12f a paper waiver that names no signer is refused', 'waiver_signer_missing');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'paper', %L)$q$,
         pg_temp.id('101'), pg_temp.id('405'), current_setting('myk9.w2')::jsonb->>'version_id', pg_temp.id('999')),
  '22023', 'W12f2 a paper signer who is not a person is refused', 'waiver_signer_missing');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'online', %L, 'Pat Owner')$q$,
         pg_temp.id('101'), pg_temp.id('401'), current_setting('myk9.w2')::jsonb->>'version_id', pg_temp.id('017')),
  '42501', 'W12f3 an online acceptance cannot name someone else as the signer');
SELECT pg_temp.as_user('014');

-- Every acceptance keeps its own people (Codex PR 5280 round 2). Dog 402 accepted version 2 online (W6).
-- The desk records the paper version 1 it showed: a new row, the online one untouched.
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('402')], ARRAY[(current_setting('myk9.w1')::jsonb->>'version_id')::uuid], 'paper',
  pg_temp.id('011'));
-- A second staff member (the club admin, a show official) records the same paper version: her own row.
SELECT pg_temp.as_user('016');
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('402')], ARRAY[(current_setting('myk9.w1')::jsonb->>'version_id')::uuid], 'paper',
  pg_temp.id('011'));
-- The same staff member retrying is not a new acceptance.
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('402')], ARRAY[(current_setting('myk9.w1')::jsonb->>'version_id')::uuid], 'paper',
  pg_temp.id('011'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT string_agg(v.version::text || '/' || a.method || '/' || a.signer_person_id::text || '/' || a.recorded_by::text,
                     ',' ORDER BY a.method, a.recorded_by)
   FROM public.waiver_acceptances a JOIN public.club_waiver_versions v ON v.id = a.waiver_version_id
   WHERE a.show_id = pg_temp.id('101') AND a.dog_id = pg_temp.id('402')),
  '2/online/' || pg_temp.id('011') || '/' || pg_temp.id('012') || ',' ||
  '1/paper/' || pg_temp.id('011') || '/' || pg_temp.id('014') || ',' ||
  '1/paper/' || pg_temp.id('011') || '/' || pg_temp.id('016'),
  'W12g every acceptance is kept with its own version, method, signer and recorder; a retry adds none');

-- A corrected owner accepting the same version online is her own acceptance, not the old owner's.
UPDATE public.dogs SET owner_id = pg_temp.id('017') WHERE id = pg_temp.id('402');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('018');
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('402')], ARRAY[(current_setting('myk9.w2')::jsonb->>'version_id')::uuid], 'online', NULL, 'Jo Other');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.waiver_acceptances
   WHERE show_id = pg_temp.id('101') AND dog_id = pg_temp.id('402') AND method = 'online')::text || '/' ||
  (SELECT count(*) FROM public.waiver_acceptances
   WHERE show_id = pg_temp.id('101') AND dog_id = pg_temp.id('402') AND signer_person_id = pg_temp.id('017'))::text,
  '2/1', 'W12h a new owner''s acceptance is a new row signed by her');

-- An offline replay of the same paper copy after the owner was corrected keeps the person who signed it: no new
-- row naming the new owner (Codex PR 5280 round 3).
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('402')], ARRAY[(current_setting('myk9.w1')::jsonb->>'version_id')::uuid], 'paper',
  pg_temp.id('011'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT string_agg(a.signer_person_id::text, ',') FROM public.waiver_acceptances a
   WHERE a.show_id = pg_temp.id('101') AND a.dog_id = pg_temp.id('402') AND a.method = 'paper'
     AND a.recorded_by = pg_temp.id('014')),
  pg_temp.id('011')::text, 'W12i a paper replay after an owner change adds no row and keeps the signer');

-- A replay that still carries a signer id from before a person merge records against the kept person, where the
-- earlier acceptance moved, and adds no row (Codex PR 5280 round 4). The merge is simulated as postgres: the
-- duplicate is soft-deleted into the kept record and its acceptance moves with it.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('019'), 'Pat', 'Duplicate3064', 'myk9-3064-duplicate@example.test');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('401')], ARRAY[(current_setting('myk9.w1')::jsonb->>'version_id')::uuid], 'paper',
  pg_temp.id('019'));
RESET ROLE;
UPDATE public.people SET deleted_at = now(), merged_into_id = pg_temp.id('011') WHERE id = pg_temp.id('019');
UPDATE public.waiver_acceptances SET signer_person_id = pg_temp.id('011') WHERE signer_person_id = pg_temp.id('019');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('401')], ARRAY[(current_setting('myk9.w1')::jsonb->>'version_id')::uuid], 'paper',
  pg_temp.id('019'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text || '/' || string_agg(a.signer_person_id::text, ',') FROM public.waiver_acceptances a
   WHERE a.show_id = pg_temp.id('101') AND a.dog_id = pg_temp.id('401') AND a.method = 'paper'),
  '1/' || pg_temp.id('011')::text, 'W12j a paper replay across a person merge records against the kept person');
-- A soft-deleted person who was never merged is not a signer.
INSERT INTO public.people (id, first_name, last_name, email, deleted_at)
VALUES (pg_temp.id('020'), 'Gone', 'Person3064', 'myk9-3064-gone@example.test', now());
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'paper', %L)$q$,
         pg_temp.id('101'), pg_temp.id('401'), current_setting('myk9.w1')::jsonb->>'version_id', pg_temp.id('020')),
  '22023', 'W12k a deleted person who was not merged is not a signer', 'waiver_signer_missing');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- W13 card checkout (PR 2): cart_waivers_missing names the dogs on a cart's NEW lines that still lack a
-- required waiver. A Finish Payment line (an entry already filed) is never asked again. Service role only.
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_eq(
  (has_function_privilege('authenticated', 'public.cart_waivers_missing(uuid)', 'EXECUTE')
   OR has_function_privilege('anon', 'public.cart_waivers_missing(uuid)', 'EXECUTE'))::text,
  'false', 'W13a only the service role may ask which cart dogs lack a waiver');
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
VALUES (pg_temp.id('011'), pg_temp.id('012'))
ON CONFLICT (auth_user_id) DO NOTHING;
INSERT INTO public.entry_carts (id, exhibitor_id, show_id)
SELECT pg_temp.id('811'), ep.id, pg_temp.id('101') FROM public.exhibitor_profiles ep
WHERE ep.auth_user_id = pg_temp.id('012');
-- Dog 401 accepted (W12j); dog 404 never did, but its line pays for entry 704, already filed.
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents, entry_id)
VALUES (pg_temp.id('811'), pg_temp.id('401'), pg_temp.id('302'), 2500, NULL),
       (pg_temp.id('811'), pg_temp.id('404'), pg_temp.id('302'), 2500, pg_temp.id('704'));
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.cart_waivers_missing(pg_temp.id('811')))::text,
  '0', 'W13b a covered dog and a Finish Payment line need nothing');
RESET ROLE;
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents, entry_id)
VALUES (pg_temp.id('811'), pg_temp.id('404'), pg_temp.id('301'), 2500, NULL);
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_eq(
  (SELECT string_agg(dog_id::text || '/' || (waiver_titles IS NOT NULL)::text, ',')
   FROM public.cart_waivers_missing(pg_temp.id('811'))),
  pg_temp.id('404')::text || '/true', 'W13c a new line for a dog with no acceptance is named, once');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- W14 wait list (Codex PR 5286, P1): a wait-list request is held to the entry rule, because checkout files it
-- before (or instead of) any Stripe session. Inserted directly as the signed-in caller to reach the trigger
-- (add_to_waitlist refuses a class that still has room).
-- ---------------------------------------------------------------------------
SELECT pg_temp.as_user('018');
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position)
            SELECT %L, ep.id, %L, 1 FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = %L$q$,
         pg_temp.id('301'), pg_temp.id('404'), pg_temp.id('012')),
  '23514', 'W14a the owner cannot wait-list a dog with no acceptance', 'waiver_required');
INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position)
SELECT pg_temp.id('901'), pg_temp.id('301'), ep.id, pg_temp.id('402'), 1
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.waitlist_entries WHERE id = pg_temp.id('901'))::text,
  '1', 'W14b a covered dog joins the wait list');
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.waitlist_entries SET dog_id = %L WHERE id = %L$q$, pg_temp.id('404'), pg_temp.id('901')),
  '23514', 'W14c swapping in an uncovered dog is refused', 'waiver_required');
UPDATE public.dogs SET co_owner_id = pg_temp.id('011') WHERE id = pg_temp.id('404');
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position)
            SELECT %L, ep.id, %L, 2 FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = %L$q$,
         pg_temp.id('301'), pg_temp.id('404'), pg_temp.id('012')),
  '23514', 'W14d a co-owner cannot wait-list an uncovered dog either', 'waiver_required');
SELECT pg_temp.as_user('018');
INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position)
SELECT pg_temp.id('902'), pg_temp.id('303'), ep.id, pg_temp.id('404'), 1
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
SELECT pg_temp.as_service();
INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position)
SELECT pg_temp.id('903'), pg_temp.id('302'), ep.id, pg_temp.id('404'), 1
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.waitlist_entries WHERE id IN (pg_temp.id('902'), pg_temp.id('903')))::text,
  '2', 'W14e a show with no waivers and the service role are not checked');

-- ---------------------------------------------------------------------------
-- W15 typed-name signature (PR 3a, Richard 2026-12-15): an online acceptance is the exhibitor's typed full name.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'online')$q$,
         pg_temp.id('101'), pg_temp.id('401'), current_setting('myk9.w2')::jsonb->>'version_id'),
  '22023', 'W15a an online acceptance with no typed name is refused', 'waiver_name_missing');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'online', NULL, E'\t P\t')$q$,
         pg_temp.id('101'), pg_temp.id('401'), current_setting('myk9.w2')::jsonb->>'version_id'),
  '22023', 'W15b a one-letter name is not a signature', 'waiver_name_missing');
SELECT pg_temp.expect_sqlstate(
  format($q$SELECT * FROM public.record_waiver_acceptances(%L, ARRAY[%L]::uuid[], ARRAY[%L]::uuid[], 'online', NULL, %L)$q$,
         pg_temp.id('101'), pg_temp.id('401'), current_setting('myk9.w2')::jsonb->>'version_id', repeat('a', 201)),
  '22023', 'W15c a name over 200 characters is refused', 'waiver_name_missing');
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('401')], ARRAY[(current_setting('myk9.w2')::jsonb->>'version_id')::uuid],
  'online', NULL, '  Pat    Owner  ');
-- The same name again, spaced differently: a retry under the same signer, not a new acceptance.
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('401')], ARRAY[(current_setting('myk9.w2')::jsonb->>'version_id')::uuid],
  'online', NULL, E'Pat\tOwner');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text || '/' || string_agg(DISTINCT signed_name, ',') FROM public.waiver_acceptances
   WHERE show_id = pg_temp.id('101') AND dog_id = pg_temp.id('401') AND method = 'online'
     AND signer_person_id = pg_temp.id('011')),
  '1/Pat Owner', 'W15d the typed name is stored trimmed, and the same name again adds no row');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('401')], ARRAY[(current_setting('myk9.w2')::jsonb->>'version_id')::uuid],
  'online', NULL, 'Patricia Owner');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.waiver_acceptances
   WHERE show_id = pg_temp.id('101') AND dog_id = pg_temp.id('401') AND method = 'online'
     AND signer_person_id = pg_temp.id('011'))::text,
  '2', 'W15e a different typed name is its own acceptance');
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.waiver_acceptances SET signed_name = 'Someone Else' WHERE dog_id = %L AND method = 'online'$q$,
         pg_temp.id('401')),
  '55000', 'W15f a typed name is never changed', 'waiver_acceptance_immutable');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT count(*) FROM public.record_waiver_acceptances(
  pg_temp.id('101'), ARRAY[pg_temp.id('402')], ARRAY[(current_setting('myk9.w2')::jsonb->>'version_id')::uuid],
  'paper', pg_temp.id('017'), 'Jo Other');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM public.waiver_acceptances
   WHERE dog_id = pg_temp.id('402') AND method = 'paper' AND signed_name = 'Jo Other')::text,
  '1', 'W15g a paper copy can carry the name printed on it');

-- ---------------------------------------------------------------------------
-- W16 get_club_waiver_library (PR 3b-2): what the show's Club waivers settings card reads.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.get_club_waiver_library(%L)', pg_temp.id('101')),
  '42501', 'W16a an exhibitor cannot read the club waiver library');
SELECT pg_temp.as_user('014');
SELECT set_config('myk9.w16', public.get_club_waiver_library(pg_temp.id('101'))::text, true);
SELECT set_config('myk9.w16b', public.get_club_waiver_library(pg_temp.id('102'))::text, true);
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT concat_ws('/', l->>'available', l->>'can_edit_library', jsonb_array_length(l->'waivers'))
   FROM (SELECT current_setting('myk9.w16')::jsonb AS l) x),
  'true/true/1', 'W16b the secretary gets her own club''s one waiver, never the other club''s');
SELECT pg_temp.expect_eq(
  (SELECT concat_ws('/', w->>'version', w->>'required_here', w->>'retired', w->>'changed_by_name', w->'open_shows'::text)
   FROM (SELECT current_setting('myk9.w16')::jsonb->'waivers'->0 AS w) x),
  '2/true/true/Sam Secretary3064/["MYK9-3064 Waiver Show"]',
  'W16c the current version, who changed it, and the open show that requires it');
SELECT pg_temp.expect_eq(
  (current_setting('myk9.w16')::jsonb->'waivers'->0->>'entries_on_current_version'),
  (SELECT count(*) FROM public.entries e
   WHERE e.show_id = pg_temp.id('101') AND e.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM public.waiver_acceptances a
                 WHERE a.show_id = e.show_id AND a.dog_id = e.dog_id
                   AND a.waiver_version_id = (current_setting('myk9.w2')::jsonb->>'version_id')::uuid))::text,
  'W16d the count of live entries with the current version on file');
SELECT pg_temp.expect_eq(
  (current_setting('myk9.w16') LIKE '%Pat Owner%' OR current_setting('myk9.w16') LIKE '%' || pg_temp.id('401') || '%')::text,
  'false', 'W16e the library names no signer and no dog');
SELECT pg_temp.expect_eq(
  (current_setting('myk9.w16b')::jsonb->'waivers'->0->>'required_here'),
  'false', 'W16f a show that requires no waiver says so');
SELECT pg_temp.expect_eq(
  has_function_privilege('anon', 'public.get_club_waiver_library(uuid)', 'EXECUTE')::text,
  'false', 'W16g anon cannot execute get_club_waiver_library');

-- ---------------------------------------------------------------------------
-- W17 the secretary's view of the copies on file (Entry Management).
-- ---------------------------------------------------------------------------
-- Read as postgres BEFORE switching roles: a real acceptance id and every dog with a copy.
SELECT set_config('myk9.w17_id',
  (SELECT id::text FROM public.waiver_acceptances WHERE show_id = pg_temp.id('101') ORDER BY created_at, id LIMIT 1),
  true);
SELECT set_config('myk9.w17_dogs',
  (SELECT array_agg(DISTINCT dog_id)::text FROM public.waiver_acceptances WHERE show_id = pg_temp.id('101')),
  true);
SELECT pg_temp.expect_eq((current_setting('myk9.w17_id') <> '')::text, 'true',
  'W17 setup: the show has an acceptance to test against');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('012');
SELECT pg_temp.expect_sqlstate(
  format('SELECT * FROM public.get_show_waiver_acceptances(%L, %L::uuid[])', pg_temp.id('101'), current_setting('myk9.w17_dogs')),
  '42501', 'W17a an exhibitor cannot list accepted waivers');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.get_waiver_acceptance_text(%L)', current_setting('myk9.w17_id')),
  '42501', 'W17a2 nor read an existing accepted text');
SELECT pg_temp.as_user('016');
SELECT pg_temp.expect_sqlstate(
  format('SELECT * FROM public.get_show_waiver_acceptances(%L, %L::uuid[])', pg_temp.id('101'), current_setting('myk9.w17_dogs')),
  '42501', 'W17b a club admin who is not the secretary cannot list them either');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.get_waiver_acceptance_text(%L)', current_setting('myk9.w17_id')),
  '42501', 'W17c nor read an existing accepted text');
SELECT pg_temp.as_user('014');
CREATE TEMP TABLE w17 ON COMMIT DROP AS
  SELECT * FROM public.get_show_waiver_acceptances(pg_temp.id('101'), current_setting('myk9.w17_dogs')::uuid[]);
CREATE TEMP TABLE w17_one ON COMMIT DROP AS
  SELECT * FROM public.get_show_waiver_acceptances(pg_temp.id('101'), ARRAY[pg_temp.id('403')]);
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT count(*) FROM w17)::text,
  (SELECT count(*) FROM public.waiver_acceptances WHERE show_id = pg_temp.id('101'))::text,
  'W17d the secretary sees every acceptance for the dogs asked about');
SELECT pg_temp.expect_eq(
  (SELECT count(*) FILTER (WHERE dog_id <> pg_temp.id('403')) || '/' || (count(*) > 0)::text FROM w17_one),
  '0/true', 'W17d2 the list is scoped to the entry''s dogs');
SELECT pg_temp.expect_eq(
  (SELECT concat_ws('/', version, current_version, method, signer_name, recorded_by_name)
   FROM w17 WHERE dog_id = pg_temp.id('403') AND version = 1 LIMIT 1),
  '1/2/paper/Jo Other3064/Sam Secretary3064',
  'W17e an old paper copy keeps its version beside the current one, with signer and recorder');
SELECT pg_temp.expect_eq(
  (SELECT string_agg(DISTINCT signed_name, ',' ORDER BY signed_name) FROM w17
   WHERE dog_id = pg_temp.id('401') AND method = 'online' AND signed_name IS NOT NULL),
  'Pat Owner,Patricia Owner', 'W17f each typed name is listed as signed');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('014');
SELECT pg_temp.expect_eq(
  (SELECT public.get_waiver_acceptance_text(acceptance_id)->>'body'
   FROM w17 WHERE dog_id = pg_temp.id('403') AND version = 1 LIMIT 1),
  'Version one text.', 'W17g the secretary reads the exact version-1 text that was accepted');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (has_function_privilege('anon', 'public.get_show_waiver_acceptances(uuid, uuid[])', 'EXECUTE')
   OR has_function_privilege('anon', 'public.get_waiver_acceptance_text(uuid)', 'EXECUTE'))::text,
  'false', 'W17h anon cannot execute either');

ROLLBACK;
