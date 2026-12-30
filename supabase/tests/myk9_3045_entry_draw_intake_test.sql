-- MYK9-3045 (migration 20261214191700): the no-charge draw intake.
--
-- S1 open draw show (window open), S2 first-received show, S3 closed draw show (the secretary keys mail-in).
-- Exhibitor A (owns dogs 401, 402; co-owns 403 with exhibitor B), exhibitor B (owns 403), secretary.
--
-- I1  an exhibitor's request is filed: status requested, no entry and no wait-list row
-- I2  the same exhibitor asking again returns the same request
-- I3  the co-owner asking for the same dog and class is refused (42501)
-- I4  an exhibitor cannot key a mail-in row, nor enter a dog they do not own
-- I5  a first-received show refuses (55000); a cancelled class refuses (42501)
-- I6  an exhibitor cannot enter after entries closed (42501); the secretary can key a mail-in row
-- I7  an exhibitor reads their own requests and not another exhibitor's
-- I8  withdraw: the owner can, twice is 55000, a stranger gets P0002, and a fresh request is allowed after
-- I9  the entry method cannot change once the show has requests (55000), but can on an untouched show
-- I9c a classless entry also locks the method
-- I10 after the draw has run, intake is refused (55000) and the method stays locked
-- I11 anon cannot call either function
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
  SELECT ('00000000-0000-0000-0000-000003046' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.profile_a() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012')
$f$;
CREATE FUNCTION pg_temp.profile_b() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('016')
$f$;

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
END;
$f$;

-- Fixtures
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3045 Intake Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'OwnerA3045', 'myk9-3045b-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'Secretary3045b', 'myk9-3045b-sec@example.test'),
       (pg_temp.id('015'), 'Casey', 'OwnerB3045', 'myk9-3045b-b@example.test'),
       (pg_temp.id('017'), 'Robin', 'Stranger3045', 'myk9-3045b-x@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3045b-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3045b-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('016'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3045b-b@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('018'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3045b-x@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');
UPDATE public.people SET auth_user_id = pg_temp.id('016') WHERE id = pg_temp.id('015');
UPDATE public.people SET auth_user_id = pg_temp.id('018') WHERE id = pg_temp.id('017');

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('015'), pg_temp.id('016')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('016'));
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('017'), pg_temp.id('018')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('018'));

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r
WHERE r.name = 'secretary';

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 20)::timestamp AT TIME ZONE 'UTC', (today + v.close_offset)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125, v.method
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3045 Open Draw', 10, 'random_draw'),
             (pg_temp.id('102'), 'MYK9-3045 First Received', 10, 'first_received'),
             (pg_temp.id('103'), 'MYK9-3045 Closed Draw', -2, 'random_draw'),
             (pg_temp.id('104'), 'MYK9-3045 Untouched', 10, 'first_received')
     ) AS v(id, name, close_offset, method);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'T1', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('202'), pg_temp.id('102'), 'T2', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('203'), pg_temp.id('103'), 'T3', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true),
  (pg_temp.id('302'), pg_temp.id('201'), 'Container Novice A', 'Container', 'Novice', 'cancelled', 'manual', 30, 3, true),
  (pg_temp.id('303'), pg_temp.id('202'), 'First Received Class', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true),
  (pg_temp.id('304'), pg_temp.id('203'), 'Closed Draw Class', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id, co_owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3045b Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011'), NULL),
       (pg_temp.id('402'), 'MYK9-3045b Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011'), NULL),
       (pg_temp.id('403'), 'MYK9-3045b Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011'), pg_temp.id('015')),
       (pg_temp.id('405'), 'MYK9-3045b Dog 5', 'Cinco', 'Beagle', 'active', pg_temp.id('017'), NULL);

SELECT set_config('myk9.pa', pg_temp.profile_a()::text, true);

-- I1 / I2
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.id('012'));

SELECT set_config('myk9.req1',
  to_jsonb(public.request_entry_draw(pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('401'), NULL, 'Pat Owner'))::text, true);
SELECT pg_temp.expect_eq(
  (current_setting('myk9.req1')::jsonb) ->> 'status', 'requested', 'I1a the request is filed');
SELECT pg_temp.expect_eq(
  (SELECT (public.request_entry_draw(pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('401'))).id::text),
  (current_setting('myk9.req1')::jsonb) ->> 'id', 'I2 asking again returns the same request');

RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT (SELECT count(*) FROM public.entries e WHERE e.class_id = pg_temp.id('301'))::text || '/' ||
          (SELECT count(*) FROM public.waitlist_entries w WHERE w.class_id = pg_temp.id('301'))::text || '/' ||
          (SELECT count(*) FROM public.entry_draw_requests r WHERE r.class_id = pg_temp.id('301'))::text),
  '0/0/1', 'I1b no entry, no wait-list row, one request');

-- I3, I4, I5
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.id('016'));
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)', pg_temp.id('301'), pg_temp.profile_b(), pg_temp.id('401')),
  'P0001', 'I3a a dog the caller does not own is refused');

SELECT pg_temp.act_as(pg_temp.id('012'));
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L, NULL, NULL, ''mail_in'')',
         pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('402')),
  'P0001', 'I4a an exhibitor cannot key a mail-in row');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)', pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('405')),
  'P0001', 'I4b an exhibitor cannot enter a dog they do not own');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)', pg_temp.id('303'), current_setting('myk9.pa')::uuid, pg_temp.id('401')),
  '55000', 'I5a a first-received show has no draw entries');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)', pg_temp.id('302'), current_setting('myk9.pa')::uuid, pg_temp.id('401')),
  '42501', 'I5b a cancelled class cannot be entered');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)', pg_temp.id('304'), current_setting('myk9.pa')::uuid, pg_temp.id('401')),
  '42501', 'I6a an exhibitor cannot enter after entries closed');

-- I3 proper: co-owner (B) asks for dog 403 after A did.
SELECT public.request_entry_draw(pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('403'));
SELECT pg_temp.act_as(pg_temp.id('016'));
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)', pg_temp.id('301'), pg_temp.profile_b(), pg_temp.id('403')),
  '42501', 'I3 the co-owner cannot take the same dog and class');

-- I7: B reads nothing of A's
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entry_draw_requests), '0', 'I7a another exhibitor sees none of A''s requests');
SELECT pg_temp.act_as(pg_temp.id('012'));
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entry_draw_requests), '2', 'I7b an exhibitor reads their own requests');

-- I8 withdraw
SELECT pg_temp.act_as(pg_temp.id('018'));
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.withdraw_entry_draw_request(%L)', (current_setting('myk9.req1')::jsonb) ->> 'id'),
  'P0002', 'I8a a stranger cannot withdraw it');
SELECT pg_temp.act_as(pg_temp.id('012'));
SELECT pg_temp.expect_eq(
  (SELECT (public.withdraw_entry_draw_request(((current_setting('myk9.req1')::jsonb) ->> 'id')::uuid)).status),
  'void', 'I8b the owner withdraws it');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.withdraw_entry_draw_request(%L)', (current_setting('myk9.req1')::jsonb) ->> 'id'),
  '55000', 'I8c withdrawing twice is refused');
SELECT pg_temp.expect_eq(
  (SELECT ((public.request_entry_draw(pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('401'))).id::text
           <> ((current_setting('myk9.req1')::jsonb) ->> 'id'))::text),
  'true', 'I8d a fresh request is allowed after a withdraw');

-- I6c the secretary's own ONLINE request follows the window like anyone's
SELECT pg_temp.act_as(pg_temp.id('014'));
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)',
         pg_temp.id('304'), current_setting('myk9.pa')::uuid, pg_temp.id('402')),
  '42501', 'I6c a manager''s online request after close is refused');

-- I6b the secretary keys a mail-in row on the closed show
SELECT pg_temp.act_as(pg_temp.id('014'));
SELECT pg_temp.expect_eq(
  (SELECT (public.request_entry_draw(pg_temp.id('304'), current_setting('myk9.pa')::uuid, pg_temp.id('402'), NULL, 'Pat Owner', 'mail_in')).joined_via),
  'mail_in', 'I6b the secretary keys a mailed entry after close');

-- I9
RESET ROLE;
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_method = ''first_received'' WHERE id = %L', pg_temp.id('101')),
  '55000', 'I9a the method is locked once requests exist');
INSERT INTO public.entries (id, dog_id, show_id, entry_status)
VALUES (pg_temp.id('702'), pg_temp.id('401'), pg_temp.id('102'), 'confirmed');
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_method = ''random_draw'' WHERE id = %L', pg_temp.id('102')),
  '55000', 'I9c an entry with no class still locks the method');
UPDATE public.shows SET entry_method = 'random_draw' WHERE id = pg_temp.id('104');
SELECT pg_temp.expect_eq(
  (SELECT entry_method FROM public.shows WHERE id = pg_temp.id('104')),
  'random_draw', 'I9b the method can change on an untouched show');

-- I9d entries that still occupy entries_dog_class_unique_idx block a request; withdrawn ones do not
-- Fixture rows seeded directly; the pre-draw admission trigger (20261215031700) would refuse them.
SELECT set_config('myk9.entry_draw_running', 'on', true);
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('703'), pg_temp.id('402'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'confirmed'),
       (pg_temp.id('704'), pg_temp.id('405'), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'not_accepted');
SELECT set_config('myk9.entry_draw_running', '', true);
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L, NULL, NULL, ''mail_in'')',
         pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('402')),
  '23505', 'I9d a live entry blocks a draw request');
-- MYK9-3749: a declined entry no longer holds the class, so the secretary may key it again.
SELECT pg_temp.expect_eq(
  (SELECT status FROM public.request_entry_draw(
     pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('405'), NULL, NULL, 'mail_in')),
  'requested', 'I9e a not_accepted entry does not block a mailed draw request');

-- I10
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as(pg_temp.id('014'));
SELECT public.run_entry_draw(pg_temp.id('103'));
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L, NULL, NULL, ''mail_in'')',
         pg_temp.id('304'), current_setting('myk9.pa')::uuid, pg_temp.id('401')),
  '55000', 'I10a intake is refused after the draw');
RESET ROLE;
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_method = ''first_received'' WHERE id = %L', pg_temp.id('103')),
  '55000', 'I10b the method stays locked after the draw');

-- I11
SET LOCAL ROLE anon;
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, %L, %L)', pg_temp.id('301'), current_setting('myk9.pa')::uuid, pg_temp.id('401')),
  '42501', 'I11a anon cannot request');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.withdraw_entry_draw_request(%L)', pg_temp.id('301')),
  '42501', 'I11b anon cannot withdraw');
RESET ROLE;

ROLLBACK;
