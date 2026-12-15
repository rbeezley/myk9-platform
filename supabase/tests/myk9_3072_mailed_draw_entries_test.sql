-- MYK9-3072 (migration 20261215153700): the secretary keys a mailed draw entry for an owner with no account.
--
-- M1 the secretary keys a mailed request with no exhibitor; a retry returns the same row
-- M2 no exhibitor is refused for an online request, for a dog with no owner, and for an exhibitor
-- M3 the tables refuse a row with no exhibitor unless it is mail-in
-- W1 intake asks for the show's waivers; W2 the draw voids a request whose dog lost cover, and still runs
-- D1 the draw files mailed requests as mail-in wait-list rows with no exhibitor: drawn in is an offer held
--    for the secretary, not drawn waits; neither queues an offer notification
-- D2 a mailed request cannot claim a dog's wait-list row that belongs to an exhibitor (void)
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
  SELECT ('00000000-0000-0000-0000-000030723' || p_suffix)::uuid
$f$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3072 Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'OwnerM3072', 'myk9-3072m-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'SecretaryM3072', 'myk9-3072m-sec@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3072m-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3072m-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r
WHERE r.name = 'secretary';

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 20)::timestamp AT TIME ZONE 'UTC', (today - 2)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125, v.method
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3072 M Draw', 'random_draw'),
             (pg_temp.id('102'), 'MYK9-3072 M First', 'first_received'),
             (pg_temp.id('103'), 'MYK9-3072 M Cart Lock', 'first_received'),
             (pg_temp.id('104'), 'MYK9-3072 M Fulfilling Only', 'first_received'),
             (pg_temp.id('105'), 'MYK9-3072 M Empty Draw', 'random_draw')
     ) AS v(id, name, method);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'T1', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('202'), pg_temp.id('102'), 'T2', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('203'), pg_temp.id('103'), 'T3', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries, allow_waitlist)
VALUES (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true),
       (pg_temp.id('302'), pg_temp.id('202'), 'Interior Novice B', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true),
       (pg_temp.id('303'), pg_temp.id('203'), 'Interior Novice C', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3072m Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3072m Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3072m Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011'));

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('401'), 'AKC', 'SR31720001', true),
       (pg_temp.id('402'), 'AKC', 'SR31720002', true),
       (pg_temp.id('403'), 'AKC', 'SR31720003', true);

CREATE FUNCTION pg_temp.profile() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012')
$f$;


-- An owner with no myK9 account, and her dogs.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('015'), 'Nora', 'NoAccountM3072', NULL);
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('404'), 'MYK9-3072m Dog 4', 'Cuatro', 'Beagle', 'active', pg_temp.id('015')),
       (pg_temp.id('405'), 'MYK9-3072m Dog 5', 'Cinco', 'Beagle', 'active', pg_temp.id('015')),
       (pg_temp.id('406'), 'MYK9-3072m Dog 6', 'Seis', 'Beagle', 'active', NULL);

CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$f$;

-- M1: the secretary keys a mailed request with no exhibitor.
SELECT pg_temp.as_user(pg_temp.id('014'));
SELECT pg_temp.expect_eq(
  (SELECT (r.exhibitor_id IS NULL AND r.joined_via = 'mail_in' AND r.status = 'requested')::text
   FROM public.request_entry_draw(pg_temp.id('301'), NULL, pg_temp.id('404'), NULL, 'Nora N', 'mail_in') r),
  'true', 'M1a the secretary keys a mailed draw entry with no exhibitor');
SELECT pg_temp.expect_eq(
  (SELECT r.id::text FROM public.request_entry_draw(pg_temp.id('301'), NULL, pg_temp.id('404'), NULL, 'Nora N', 'mail_in') r),
  (SELECT r.id::text FROM public.entry_draw_requests r WHERE r.dog_id = pg_temp.id('404')),
  'M1b a retry returns the same request');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entry_draw_requests r WHERE r.dog_id = pg_temp.id('404')), '1',
  'M1c the retry added no second request');

-- M2: no exhibitor is refused everywhere else.
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, NULL, %L, NULL, NULL, ''online'')', pg_temp.id('301'), pg_temp.id('405')),
  '22004', 'M2a no exhibitor on an online request is refused');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, NULL, %L, NULL, NULL, ''mail_in'')', pg_temp.id('301'), pg_temp.id('406')),
  '22004', 'M2b no exhibitor for a dog with no owner on record is refused');
SELECT pg_temp.as_user(pg_temp.id('012'));
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, NULL, %L, NULL, NULL, ''mail_in'')', pg_temp.id('301'), pg_temp.id('405')),
  'P0001', 'M2c an exhibitor cannot key a mailed entry');
SELECT pg_temp.as_user(pg_temp.id('014'));

-- M3: the tables refuse a row with no exhibitor unless it is mail-in.
SELECT pg_temp.expect_sqlstate(
  format('INSERT INTO public.entry_draw_requests (show_id, class_id, dog_id, joined_via) VALUES (%L, %L, %L, ''online'')',
         pg_temp.id('101'), pg_temp.id('301'), pg_temp.id('405')),
  '23514', 'M3a an online draw request needs an exhibitor');
SELECT pg_temp.expect_sqlstate(
  format('INSERT INTO public.waitlist_entries (class_id, dog_id, position, joined_via) VALUES (%L, %L, 99, ''online'')',
         pg_temp.id('302'), pg_temp.id('405')),
  '23514', 'M3b an online wait-list row needs an exhibitor');

-- D: the draw, with fixed outcomes (no dependence on the seed).
--   Class 301 takes 3 and gets 3 live requests (mailed 404, online 402 and 403): all are drawn in.
--   Class 304 takes 1 and already holds a paid entry: mailed 405 waits.
--   Mailed 407 claims nothing: dog 407 already waits in 301 under the exhibitor's profile (void, D2).
--   Mailed 408 lost its waiver cover after intake (the show added a waiver): void, and the draw still runs (W2).
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('407'), 'MYK9-3072m Dog 7', 'Siete', 'Beagle', 'active', pg_temp.id('015')),
       (pg_temp.id('408'), 'MYK9-3072m Dog 8', 'Ocho', 'Beagle', 'active', pg_temp.id('015'));
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries, allow_waitlist)
VALUES (pg_temp.id('304'), pg_temp.id('201'), 'Exterior Novice A', 'Exterior', 'Novice', 'upcoming', 'manual', 30, 1, true);

-- The full class: one paid entry, inserted as the draw itself would (the draw show refuses entries before its draw).
SELECT set_config('myk9.entry_draw_running', 'on', true);
INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status)
VALUES (pg_temp.id('401'), pg_temp.id('304'), pg_temp.id('101'), pg_temp.id('201'), 'paid');
SELECT set_config('myk9.entry_draw_running', '', true);

SELECT public.request_entry_draw(pg_temp.id('304'), NULL, pg_temp.id('405'), NULL, NULL, 'mail_in');
SELECT public.request_entry_draw(pg_temp.id('301'), NULL, pg_temp.id('407'), NULL, NULL, 'mail_in');
SELECT public.request_entry_draw(pg_temp.id('301'), NULL, pg_temp.id('408'), NULL, NULL, 'mail_in');
INSERT INTO public.entry_draw_requests (show_id, class_id, exhibitor_id, dog_id, joined_via)
VALUES (pg_temp.id('101'), pg_temp.id('301'), pg_temp.profile(), pg_temp.id('402'), 'online'),
       (pg_temp.id('101'), pg_temp.id('301'), pg_temp.profile(), pg_temp.id('403'), 'online');

-- D2 setup: dog 407 already waits in class 301 under the exhibitor's profile (a co-owner's row).
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('301'), pg_temp.profile(), pg_temp.id('407'), 1, 'online');

-- W setup: the club adds a waiver to the show. Dogs 402, 403, 404, 405 and 407 have it on paper; only 408 does
-- not, so D2 (407) reaches the exhibitor comparison and W2 (408) is the only waiver void.
INSERT INTO public.club_waivers (id, club_id) VALUES (pg_temp.id('601'), pg_temp.id('021'));
INSERT INTO public.club_waiver_versions (id, waiver_id, version, title, body)
VALUES (pg_temp.id('611'), pg_temp.id('601'), 1, 'MYK9-3072 Release', 'I release the club.');
INSERT INTO public.show_waivers (show_id, waiver_id) VALUES (pg_temp.id('101'), pg_temp.id('601'));
INSERT INTO public.waiver_acceptances (show_id, dog_id, waiver_id, waiver_version_id, signer_person_id, method, recorded_by)
SELECT pg_temp.id('101'), d, pg_temp.id('601'), pg_temp.id('611'), pg_temp.id('015'), 'paper', pg_temp.id('014')
FROM unnest(ARRAY[pg_temp.id('402'), pg_temp.id('403'), pg_temp.id('404'), pg_temp.id('405'), pg_temp.id('407')]) AS d;

-- W1: with the waiver in place, intake asks for it, mailed or online.
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.request_entry_draw(%L, NULL, %L, NULL, NULL, ''mail_in'')', pg_temp.id('304'), pg_temp.id('408')),
  '23514', 'W1 a draw request for a dog without the show''s waivers is refused at intake');

SELECT public.run_entry_draw(pg_temp.id('101'));

SELECT pg_temp.expect_eq(
  (SELECT status FROM public.entry_draw_requests WHERE dog_id = pg_temp.id('408')),
  'void', 'W2 a request whose dog lost waiver cover is void, and the draw still ran');

SELECT pg_temp.expect_eq(
  (SELECT status FROM public.entry_draw_requests WHERE dog_id = pg_temp.id('407')),
  'void', 'D2 a mailed request cannot claim an exhibitor''s wait-list row for the same dog');

SELECT pg_temp.expect_eq(
  (SELECT string_agg(r.status, ',' ORDER BY r.dog_id) FROM public.entry_draw_requests r
   WHERE r.show_id = pg_temp.id('101') AND r.dog_id IN (pg_temp.id('402'), pg_temp.id('403'), pg_temp.id('404'), pg_temp.id('405'))),
  'drawn_in,drawn_in,drawn_in,waitlisted', 'D1a 301 draws all three in; 405 waits in the full class 304');

SELECT pg_temp.expect_eq(
  (SELECT string_agg((w.exhibitor_id IS NULL AND w.joined_via = 'mail_in')::text, ',' ORDER BY r.dog_id)
   FROM public.entry_draw_requests r JOIN public.waitlist_entries w ON w.id = r.waitlist_entry_id
   WHERE r.dog_id IN (pg_temp.id('404'), pg_temp.id('405'))),
  'true,true', 'D1b both mailed requests are mail-in wait-list rows with no exhibitor');

SELECT pg_temp.expect_eq(
  (SELECT (w.status = 'offered' AND e.entry_status = 'pending-payment')::text
   FROM public.entry_draw_requests r
   JOIN public.waitlist_entries w ON w.id = r.waitlist_entry_id
   JOIN public.entries e ON e.id = w.promoted_entry_id
   WHERE r.dog_id = pg_temp.id('404')),
  'true', 'D1c drawn in with no account: an entry waiting for payment, held for the secretary');

SELECT pg_temp.expect_eq(
  (SELECT (w.status = 'waiting' AND w.promoted_entry_id IS NULL)::text
   FROM public.entry_draw_requests r JOIN public.waitlist_entries w ON w.id = r.waitlist_entry_id
   WHERE r.dog_id = pg_temp.id('405')),
  'true', 'D1d not drawn in with no account: waiting on the list');

SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.waitlist_notification_events ev
   JOIN public.waitlist_entries w ON w.id = ev.waitlist_entry_id
   WHERE w.exhibitor_id IS NULL),
  '0', 'D1e no offer notification is queued for a row with no exhibitor');

ROLLBACK;
