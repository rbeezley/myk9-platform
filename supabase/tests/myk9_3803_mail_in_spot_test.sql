-- MYK9-3803 (migration 20261230151700): an entry show staff add uses one of the held mail-in spots.
--
-- M1 with 4 of 10 held and nothing entered, online entry has 6 spots
-- M2 two staff entries use two held spots: still 6 online, 2 held
-- M3 an entry added by someone who is not show staff uses no held spot
-- M4 more staff entries than held spots: nothing held, never below zero
-- M5 a signed-in caller cannot change the marker afterwards
-- M6 an online wait-list row offered by the secretary uses no held spot; a mailed one does
-- M7 the secretary's own entry through the exhibitor flow uses no held spot; one she adds does
-- M8 with online entry full and spots still held, a mailed row is offered and an online one refused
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

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000038030' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.as_user(p_uid uuid) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$f$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3803 Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'OwnerF3803', 'myk9-3803-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'SecretaryF3803', 'myk9-3803-sec@example.test'),
       (pg_temp.id('015'), 'Jo', 'JudgeF3803', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3803-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3803-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r
WHERE r.name = 'secretary';

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, allow_waitlist,
                          default_judge_day_capacity, mail_in_strategy, mail_in_value)
SELECT pg_temp.id('101'), 'MYK9-3803 Show', 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 20)::timestamp AT TIME ZONE 'UTC', (today + 2)::timestamp AT TIME ZONE 'UTC',
       true, 10, 'fixed', 4
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'T1', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries, allow_waitlist)
VALUES (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 50, true);

INSERT INTO public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at)
VALUES (pg_temp.id('015'), pg_temp.id('101'), pg_temp.id('201'), pg_temp.id('301'), 'confirmed', now());

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT pg_temp.id('4' || lpad(n::text, 2, '0')), 'MYK9-3803 Dog ' || n, 'D' || n, 'Beagle', 'active', pg_temp.id('011')
FROM generate_series(1, 9) n;

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT pg_temp.id('4' || lpad(n::text, 2, '0')), 'AKC', 'SR3803000' || n, true
FROM generate_series(1, 9) n;

CREATE FUNCTION pg_temp.enter(p_n text) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status, entry_fee, payment_status)
  VALUES (pg_temp.id('4' || p_n), pg_temp.id('301'), pg_temp.id('101'), pg_temp.id('201'), 'confirmed', 30, 'pending');
$f$;

-- "available online / held"
CREATE FUNCTION pg_temp.spots() RETURNS text LANGUAGE sql AS $f$
  SELECT c.available_spots || '/' || c.mail_in_reserved
  FROM public.get_judge_day_capacity_live(
    pg_temp.id('015'), pg_temp.id('101'), (now() AT TIME ZONE 'UTC')::date + 30) c
$f$;

SELECT pg_temp.expect_eq(pg_temp.spots(), '6/4', 'M1 four of ten spots are held');

SELECT pg_temp.as_user(pg_temp.id('014'));
SELECT pg_temp.enter('01');
SELECT pg_temp.enter('02');
SELECT pg_temp.expect_eq(pg_temp.spots(), '6/2', 'M2 staff entries use held spots');

SELECT pg_temp.as_user(pg_temp.id('012'));
SELECT pg_temp.enter('03');
SELECT pg_temp.expect_eq(pg_temp.spots(), '5/2', 'M3 a non-staff entry uses no held spot');

SELECT pg_temp.as_user(pg_temp.id('014'));
SELECT pg_temp.enter('04');
SELECT pg_temp.enter('05');
SELECT pg_temp.enter('06');
SELECT pg_temp.expect_eq(pg_temp.spots(), '4/0', 'M4 the hold never goes below zero');

UPDATE public.entries SET mail_in_spot = false WHERE dog_id = pg_temp.id('401');
SELECT pg_temp.expect_eq(
  (SELECT mail_in_spot::text FROM public.entries WHERE dog_id = pg_temp.id('401')),
  'true', 'M5 a signed-in caller cannot change the marker');

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
SELECT pg_temp.id('301'), ep.id, pg_temp.id('407'), 1, 'online'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('301'), NULL, pg_temp.id('408'), 2, 'mail_in');

SELECT public.promote_waitlist_entry(w.id) FROM public.waitlist_entries w
 WHERE w.class_id = pg_temp.id('301') AND w.dog_id = pg_temp.id('407');
SELECT public.promote_waitlist_entry(w.id) FROM public.waitlist_entries w
 WHERE w.class_id = pg_temp.id('301') AND w.dog_id = pg_temp.id('408');
SELECT pg_temp.expect_eq(
  (SELECT string_agg(e.mail_in_spot::text, ',' ORDER BY e.dog_id) FROM public.entries e
    WHERE e.dog_id IN (pg_temp.id('407'), pg_temp.id('408'))),
  'false,true', 'M6 only the mailed wait-list row uses a held spot');

-- M7 / M8: a second trial day, so the judge starts again from four of ten held.
INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('202'), pg_temp.id('101'), 'T2', (now() AT TIME ZONE 'UTC')::date + 31, 'AKC', 'Nosework', 'UTC');
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries, allow_waitlist)
VALUES (pg_temp.id('302'), pg_temp.id('202'), 'Interior Novice B', 'Interior', 'Novice', 'upcoming', 'manual', 30, 50, true);
INSERT INTO public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at)
VALUES (pg_temp.id('015'), pg_temp.id('101'), pg_temp.id('202'), pg_temp.id('302'), 'confirmed', now());

CREATE FUNCTION pg_temp.submit(p_n text, p_source text) RETURNS void LANGUAGE sql AS $f$
  SELECT public.submit_show_entries(
    pg_temp.id('101'), NULL::uuid,
    jsonb_build_array(jsonb_build_object(
      'dog_id', pg_temp.id('4' || p_n), 'class_id', pg_temp.id('302'),
      'submission_source', p_source)), gen_random_uuid(), 'check');
$f$;

UPDATE public.people SET street_address = '1 Test Way', city = 'Town', state = 'KS', zip_code = '66601'
 WHERE id IN (pg_temp.id('011'), pg_temp.id('013'));
UPDATE public.dogs SET owner_id = pg_temp.id('013') WHERE id = pg_temp.id('409');
SELECT pg_temp.submit('09', 'self_service');
SELECT pg_temp.submit('01', 'organizer');
SELECT pg_temp.expect_eq(
  (SELECT string_agg(e.mail_in_spot::text, ',' ORDER BY e.dog_id) FROM public.entries e
    WHERE e.class_id = pg_temp.id('302')),
  'true,false', 'M7 only the entry the secretary adds uses a held spot');

-- Fill online entry: capacity 10, 3 held, so five more non-staff entries leave nothing online.
SELECT pg_temp.as_user(pg_temp.id('012'));
INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status, entry_fee, payment_status)
SELECT pg_temp.id('4' || lpad(n::text, 2, '0')), pg_temp.id('302'), pg_temp.id('101'), pg_temp.id('202'), 'confirmed', 30, 'pending'
FROM generate_series(2, 6) n;
SELECT pg_temp.as_user(pg_temp.id('014'));
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
SELECT pg_temp.id('302'), ep.id, pg_temp.id('407'), 1, 'online'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('302'), NULL, pg_temp.id('408'), 2, 'mail_in');

DO $d$
BEGIN
  PERFORM public.promote_waitlist_entry(w.id) FROM public.waitlist_entries w
   WHERE w.class_id = pg_temp.id('302') AND w.dog_id = pg_temp.id('407');
  RAISE EXCEPTION 'FAIL M8a: an online row was offered into a held spot';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE '%capacity is full%' THEN RAISE; END IF;
  RAISE NOTICE 'PASS M8a an online row cannot take a held spot';
END;
$d$;

SELECT public.promote_waitlist_entry(w.id) FROM public.waitlist_entries w
 WHERE w.class_id = pg_temp.id('302') AND w.dog_id = pg_temp.id('408');
SELECT pg_temp.expect_eq(
  (SELECT e.entry_status || '/' || e.mail_in_spot::text FROM public.entries e
    WHERE e.class_id = pg_temp.id('302') AND e.dog_id = pg_temp.id('408')),
  'pending-payment/true', 'M8b a mailed row takes a held spot');

ROLLBACK;
