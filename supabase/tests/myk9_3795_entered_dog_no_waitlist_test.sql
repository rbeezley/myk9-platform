-- MYK9-3795 (migration 20261230071900): a dog already entered in a class cannot join
-- that class's wait list, through add_to_waitlist (exhibitor or secretary) or through
-- evaluate_entry_capacity (submit_show_entries, paid card lines). An offer's 'offered'
-- row beside its own entry is still answered as before. Fixtures follow
-- myk9_3749_dead_entries_allow_reentry_test.sql.
--
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.

BEGIN;

CREATE FUNCTION pg_temp.expect(label text, got text, want text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF got IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'FAIL %: expected %, got %', label, want, got;
  END IF;
  RAISE NOTICE 'PASS %', label;
END;
$$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES ('00000000-0000-0000-0000-000003795001', 'MYK9-3795 Club', now());

INSERT INTO public.club_stripe_accounts (club_id, stripe_account_id, onboarding_complete, payouts_enabled, livemode)
VALUES ('00000000-0000-0000-0000-000003795001', 'acct_myk93795_ready', true, true, false);

SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET stripe_livemode = false WHERE id = true;
RESET ROLE;

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee)
VALUES ('00000000-0000-0000-0000-000003795101', 'MYK9-3795 Show', 'UKC',
        current_date + 20, current_date + 21, '00000000-0000-0000-0000-000003795001', 'published',
        (current_date - 10)::timestamptz, (current_date + 10)::timestamptz, true, true, true, 30);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type)
VALUES ('00000000-0000-0000-0000-000003795201', '00000000-0000-0000-0000-000003795101',
        'MYK9-3795 Trial', current_date + 20, 'UKC', 'Nosework');

-- Classes 01..03. status_source 'manual' so the derivation trigger cannot
-- rewrite the fixture status. 01 and 03 take one dog and a wait list; 02 has room.
INSERT INTO public.classes (id, trial_id, name, element, level, section, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
SELECT ('00000000-0000-0000-0000-0000037953' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000003795201', 'MYK9-3795 Class ' || n,
       'Container', 'Novice B', 'S' || n, 'upcoming', 'manual', 30,
       CASE WHEN n <> 2 THEN 1 END, true
FROM generate_series(1, 3) AS n;

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000003795011', 'MYK9-3795', 'ClubAdmin', 'myk9-3795-admin@example.test'),
  ('00000000-0000-0000-0000-000003795012', 'MYK9-3795', 'Exhibitor', 'myk9-3795-exhibitor@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000003795021', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3795-admin@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003795022', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3795-exhibitor@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003795011'::uuid, '00000000-0000-0000-0000-000003795021'::uuid),
  ('00000000-0000-0000-0000-000003795012'::uuid, '00000000-0000-0000-0000-000003795022'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003795011', roles.id, '00000000-0000-0000-0000-000003795001',
       true, '00000000-0000-0000-0000-000003795021'
FROM public.roles WHERE roles.name = 'club_admin';

-- The same person is also the club's secretary, for the secretary's wait list path.
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003795011', roles.id, '00000000-0000-0000-0000-000003795001',
       true, '00000000-0000-0000-0000-000003795021'
FROM public.roles WHERE roles.name = 'secretary';

DO $$
BEGIN
  IF (SELECT count(*) FROM public.exhibitor_profiles
       WHERE person_id = '00000000-0000-0000-0000-000003795012') <> 1 THEN
    RAISE EXCEPTION 'FIXTURE the exhibitor has no exhibitor_profiles row';
  END IF;
END $$;

-- Dogs 01..04, all owned by the exhibitor. `breed` and `call_name` are NOT
-- NULL without defaults. One primary UKC registration each satisfies
-- trg_entries_require_dog_registration.
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT ('00000000-0000-0000-0000-0000037954' || lpad(n::text, 2, '0'))::uuid,
       'MYK9-3795 Dog ' || n, 'D' || n, 'Beagle', 'active',
       '00000000-0000-0000-0000-000003795012'
FROM generate_series(1, 4) AS n;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'UKC', 'SR374' || substr(d.id::text, 35) || '01', true
FROM public.dogs d
WHERE d.id::text LIKE '00000000-0000-0000-0000-0000037954%';

INSERT INTO public.enrollments (id, show_id, handler_id)
VALUES ('00000000-0000-0000-0000-000003795501', '00000000-0000-0000-0000-000003795101',
        '00000000-0000-0000-0000-000003795012');



SET LOCAL ROLE service_role;
CREATE FUNCTION pg_temp.put(n int, dog int, cls int, status text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, check_in_status,
                              payment_status, entry_fee)
  VALUES (('00000000-0000-0000-0000-0000037956' || lpad(n::text, 2, '0'))::uuid,
          ('00000000-0000-0000-0000-0000037954' || lpad(dog::text, 2, '0'))::uuid,
          ('00000000-0000-0000-0000-0000037953' || lpad(cls::text, 2, '0'))::uuid,
          '00000000-0000-0000-0000-000003795101', '00000000-0000-0000-0000-000003795201',
          status, 'no-status', 'paid', 30);
$$;
CREATE FUNCTION pg_temp.exhibitor() RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.exhibitor_profiles
   WHERE person_id = '00000000-0000-0000-0000-000003795012';
$$;
CREATE FUNCTION pg_temp.verdict(cls int, dog int) RETURNS text
LANGUAGE sql AS $$
  SELECT outcome || coalesce(': ' || denial_reason, '')
  FROM public.evaluate_entry_capacity(
    ('00000000-0000-0000-0000-0000037953' || lpad(cls::text, 2, '0'))::uuid,
    ('00000000-0000-0000-0000-0000037954' || lpad(dog::text, 2, '0'))::uuid,
    pg_temp.exhibitor(), NULL, 'self_service', false, NULL);
$$;
CREATE FUNCTION pg_temp.waiting(cls int, dog int) RETURNS text
LANGUAGE sql AS $$
  SELECT count(*)::text FROM public.waitlist_entries
   WHERE class_id = ('00000000-0000-0000-0000-0000037953' || lpad(cls::text, 2, '0'))::uuid
     AND dog_id = ('00000000-0000-0000-0000-0000037954' || lpad(dog::text, 2, '0'))::uuid
     AND status IN ('waiting', 'offered');
$$;

-- Dog 01 is entered and paid in class 01 (which it fills) and class 02 (which has room).
SELECT pg_temp.put(1, 1, 1, 'confirmed');
SELECT pg_temp.put(2, 1, 2, 'confirmed');

-- submit_show_entries' path: a full class turns the entered dog away in words, no row.
SELECT pg_temp.expect('an entered dog is refused the wait list of its full class',
  pg_temp.verdict(1, 1), 'denied: dog is already entered in this class');
SELECT pg_temp.expect('no wait-list row was written for it', pg_temp.waiting(1, 1), '0');
SELECT pg_temp.expect('a dog not entered still joins the wait list',
  pg_temp.verdict(1, 2), 'waitlisted');

-- Dog 03 holds an offer in class 03: the 'offered' row and its pending entry.
SELECT pg_temp.put(3, 3, 3, 'pending-payment');
INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position, status, joined_via)
VALUES ('00000000-0000-0000-0000-000003795701', '00000000-0000-0000-0000-000003795303',
        pg_temp.exhibitor(), '00000000-0000-0000-0000-000003795403', 1, 'offered', 'online');
SELECT pg_temp.expect('an offer keeps its own row beside its entry',
  pg_temp.verdict(3, 3), 'waitlisted');

-- Dog 04: pulled from class 02 (room) and moved out of class 01 (full). Their own refusals
-- keep their words for the exhibitor.
SELECT pg_temp.put(4, 4, 2, 'confirmed');
UPDATE public.entries SET check_in_status = 'pulled'
 WHERE id = '00000000-0000-0000-0000-000003795604';
SELECT pg_temp.put(5, 4, 1, 'moved');
RESET ROLE;

-- The exhibitor, through add_to_waitlist: refused for a full class and for one with room
-- (never "a spot opened"); pulled and moved dogs keep their own words; a retry on the offer
-- still gets its row back.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003795022', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000003795022","role":"authenticated","app_metadata":{}}', true);
DO $$
DECLARE
  v_cls text;
BEGIN
  FOREACH v_cls IN ARRAY ARRAY['00000000-0000-0000-0000-000003795301',
                               '00000000-0000-0000-0000-000003795302'] LOOP
    BEGIN
      PERFORM public.add_to_waitlist(
        v_cls::uuid, pg_temp.exhibitor(), '00000000-0000-0000-0000-000003795401',
        NULL, 'online', NULL);
      RAISE EXCEPTION 'FAIL the wait list took an entered dog (class %)', v_cls;
    EXCEPTION WHEN insufficient_privilege THEN
      IF SQLERRM NOT LIKE 'This class cannot be waitlisted, because the dog is already entered in it: %' THEN
        RAISE EXCEPTION 'FAIL exhibitor message: %', SQLERRM;
      END IF;
      RAISE NOTICE 'PASS the exhibitor is told the dog is entered (class %)', v_cls;
    END;
  END LOOP;

  BEGIN
    PERFORM public.add_to_waitlist(
      '00000000-0000-0000-0000-000003795302', pg_temp.exhibitor(),
      '00000000-0000-0000-0000-000003795404', NULL, 'online', NULL);
    RAISE EXCEPTION 'FAIL the wait list took a pulled dog';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE '%after the dog was withdrawn or pulled from it%' THEN
      RAISE EXCEPTION 'FAIL pulled message: %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS a pulled dog keeps its own refusal';
  END;

  BEGIN
    PERFORM public.add_to_waitlist(
      '00000000-0000-0000-0000-000003795301', pg_temp.exhibitor(),
      '00000000-0000-0000-0000-000003795404', NULL, 'online', NULL);
    RAISE EXCEPTION 'FAIL the wait list took a moved dog';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE '%after the dog was moved out of it%' THEN
      RAISE EXCEPTION 'FAIL moved message: %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS a moved dog keeps its own refusal';
  END;

  IF (public.add_to_waitlist(
        '00000000-0000-0000-0000-000003795303', pg_temp.exhibitor(),
        '00000000-0000-0000-0000-000003795403', NULL, 'online', NULL)).id
     IS DISTINCT FROM '00000000-0000-0000-0000-000003795701'::uuid THEN
    RAISE EXCEPTION 'FAIL a retry on an offer did not get its row back';
  END IF;
  RAISE NOTICE 'PASS a retry on an offer gets its row back';
END $$;
RESET ROLE;

-- The secretary's mail-in path refuses the same way.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003795021', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000003795021","role":"authenticated","app_metadata":{}}', true);
DO $$
BEGIN
  PERFORM public.add_to_waitlist(
    '00000000-0000-0000-0000-000003795301', NULL,
    '00000000-0000-0000-0000-000003795401', NULL, 'mail_in', NULL);
  RAISE EXCEPTION 'FAIL the secretary waitlisted an entered dog';
EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM NOT LIKE '%the dog is already entered in it%' THEN
    RAISE EXCEPTION 'FAIL secretary message: %', SQLERRM;
  END IF;
  RAISE NOTICE 'PASS the secretary cannot waitlist an entered dog';
END $$;
RESET ROLE;

SELECT pg_temp.expect('still no wait-list row for the entered dog', pg_temp.waiting(1, 1), '0');

ROLLBACK;
