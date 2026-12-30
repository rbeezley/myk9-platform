-- MYK9-3749 (migration 20261230015300): an entry ended 'promotion-expired',
-- 'not_accepted' or 'moved' no longer blocks a new entry for that dog and class.
-- Staff may add it after any of the three; an exhibitor online only after an
-- offer ran out. Fixtures follow myk9_980_move_up_pending_and_reentry_test.sql.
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
VALUES ('00000000-0000-0000-0000-000003749001', 'MYK9-3749 Club', now());

INSERT INTO public.club_stripe_accounts (club_id, stripe_account_id, onboarding_complete, payouts_enabled, livemode)
VALUES ('00000000-0000-0000-0000-000003749001', 'acct_myk93749_ready', true, true, false);

SET LOCAL ROLE service_role;
UPDATE public.platform_settings SET stripe_livemode = false WHERE id = true;
RESET ROLE;

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee)
VALUES ('00000000-0000-0000-0000-000003749101', 'MYK9-3749 Show', 'UKC',
        current_date + 20, current_date + 21, '00000000-0000-0000-0000-000003749001', 'published',
        (current_date - 10)::timestamptz, (current_date + 10)::timestamptz, true, true, true, 30);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type)
VALUES ('00000000-0000-0000-0000-000003749201', '00000000-0000-0000-0000-000003749101',
        'MYK9-3749 Trial', current_date + 20, 'UKC', 'Nosework');

-- Classes 01..14. status_source 'manual' so the derivation trigger cannot
-- rewrite the fixture status. 14 is full (max_entries 1) with a wait list.
INSERT INTO public.classes (id, trial_id, name, element, level, section, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
SELECT ('00000000-0000-0000-0000-0000037493' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000003749201', 'MYK9-3749 Class ' || n,
       'Container', 'Novice B', 'S' || n, 'upcoming', 'manual', 30,
       CASE WHEN n = 14 THEN 1 END, n = 14
FROM generate_series(1, 14) AS n;

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000003749011', 'MYK9-3749', 'ClubAdmin', 'myk9-3749-admin@example.test'),
  ('00000000-0000-0000-0000-000003749012', 'MYK9-3749', 'Exhibitor', 'myk9-3749-exhibitor@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000003749021', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3749-admin@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003749022', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3749-exhibitor@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003749011'::uuid, '00000000-0000-0000-0000-000003749021'::uuid),
  ('00000000-0000-0000-0000-000003749012'::uuid, '00000000-0000-0000-0000-000003749022'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000003749011', roles.id, '00000000-0000-0000-0000-000003749001',
       true, '00000000-0000-0000-0000-000003749021'
FROM public.roles WHERE roles.name = 'club_admin';

DO $$
BEGIN
  IF (SELECT count(*) FROM public.exhibitor_profiles
       WHERE person_id = '00000000-0000-0000-0000-000003749012') <> 1 THEN
    RAISE EXCEPTION 'FIXTURE the exhibitor has no exhibitor_profiles row';
  END IF;
END $$;

-- Dogs 01..04, all owned by the exhibitor. `breed` and `call_name` are NOT
-- NULL without defaults. One primary UKC registration each satisfies
-- trg_entries_require_dog_registration.
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT ('00000000-0000-0000-0000-0000037494' || lpad(n::text, 2, '0'))::uuid,
       'MYK9-3749 Dog ' || n, 'D' || n, 'Beagle', 'active',
       '00000000-0000-0000-0000-000003749012'
FROM generate_series(1, 4) AS n;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'UKC', 'SR374' || substr(d.id::text, 35) || '01', true
FROM public.dogs d
WHERE d.id::text LIKE '00000000-0000-0000-0000-0000037494%';

INSERT INTO public.enrollments (id, show_id, handler_id)
VALUES ('00000000-0000-0000-0000-000003749501', '00000000-0000-0000-0000-000003749101',
        '00000000-0000-0000-0000-000003749012');


-- Dog 01: class 01 'promotion-expired', 02 'not_accepted', 03 'moved', 04 'confirmed'.
SET LOCAL ROLE service_role;
CREATE FUNCTION pg_temp.put(n int, dog int, cls int, status text) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, check_in_status,
                              payment_status, entry_fee)
  VALUES (('00000000-0000-0000-0000-0000037496' || lpad(n::text, 2, '0'))::uuid,
          ('00000000-0000-0000-0000-0000037494' || lpad(dog::text, 2, '0'))::uuid,
          ('00000000-0000-0000-0000-0000037493' || lpad(cls::text, 2, '0'))::uuid,
          '00000000-0000-0000-0000-000003749101', '00000000-0000-0000-0000-000003749201',
          status, 'no-status', 'pending', 30);
$$;
CREATE FUNCTION pg_temp.try_put(n int, dog int, cls int, status text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.put(n, dog, cls, status);
  RETURN 'ok';
EXCEPTION WHEN unique_violation THEN
  RETURN 'unique_violation';
END;
$$;
CREATE FUNCTION pg_temp.verdict(cls int, source text) RETURNS text
LANGUAGE sql AS $$
  SELECT outcome || coalesce(': ' || denial_reason, '')
  FROM public.evaluate_entry_capacity(
    ('00000000-0000-0000-0000-0000037493' || lpad(cls::text, 2, '0'))::uuid,
    '00000000-0000-0000-0000-000003749401', NULL, NULL, source, false, NULL);
$$;

SELECT pg_temp.put(1, 1, 1, 'promotion-expired');
SELECT pg_temp.put(2, 1, 2, 'not_accepted');
SELECT pg_temp.put(3, 1, 3, 'moved');
SELECT pg_temp.put(4, 1, 4, 'confirmed');

-- Who may add it again (owner, 2026-12-29).
SELECT pg_temp.expect('exhibitor may re-enter after an offer ran out',
  pg_temp.verdict(1, 'self_service'), 'available');
SELECT pg_temp.expect('exhibitor may not re-enter a declined entry',
  pg_temp.verdict(2, 'self_service'), 'denied: dog entry in this class was declined or moved');
SELECT pg_temp.expect('exhibitor may not re-enter after a move',
  pg_temp.verdict(3, 'self_service'), 'denied: dog entry in this class was declined or moved');
SELECT pg_temp.expect('staff may re-enter a declined entry', pg_temp.verdict(2, 'organizer'), 'available');
SELECT pg_temp.expect('staff may re-enter after a move', pg_temp.verdict(3, 'organizer'), 'available');

-- A stale selection that asks for the wait list is told why, not "class is full".
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003749022', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000003749022","role":"authenticated","app_metadata":{}}', true);
DO $$
BEGIN
  PERFORM public.add_to_waitlist(
    '00000000-0000-0000-0000-000003749302',
    (SELECT id FROM public.exhibitor_profiles
      WHERE person_id = '00000000-0000-0000-0000-000003749012'),
    '00000000-0000-0000-0000-000003749401', NULL, NULL, 'online');
  RAISE EXCEPTION 'FAIL the waitlist took a declined entry';
EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM NOT LIKE '%after the entry was declined or moved%' THEN
    RAISE EXCEPTION 'FAIL waitlist message: %', SQLERRM;
  END IF;
  RAISE NOTICE 'PASS the waitlist says why';
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;

-- The index: the three dead rows free the class, a live one still does not.
SELECT pg_temp.expect('new entry beside promotion-expired', pg_temp.try_put(11, 1, 1, 'confirmed'), 'ok');
SELECT pg_temp.expect('new entry beside not_accepted', pg_temp.try_put(12, 1, 2, 'confirmed'), 'ok');
SELECT pg_temp.expect('new entry beside moved', pg_temp.try_put(13, 1, 3, 'confirmed'), 'ok');
SELECT pg_temp.expect('a second live entry is still refused',
  pg_temp.try_put(14, 1, 4, 'confirmed'), 'unique_violation');

-- Dog 02 moves from class 05 to class 06, then on to 07.
SELECT pg_temp.put(21, 2, 5, 'confirmed');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003749021', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000003749021","role":"authenticated","app_metadata":{}}', true);

CREATE FUNCTION pg_temp.try(statement text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
  RETURN 'ok';
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN SQLERRM;
END;
$$;

SELECT pg_temp.expect('move 05 to 06', pg_temp.try($q$
  SELECT public.move_up_entry('00000000-0000-0000-0000-000003749621',
    '00000000-0000-0000-0000-000003749306', '00000000-0000-0000-0000-000003749622')
$q$), 'ok');
SELECT pg_temp.expect('changing back to the class it came from points at Move back', pg_temp.try($q$
  SELECT public.move_up_entry('00000000-0000-0000-0000-000003749622',
    '00000000-0000-0000-0000-000003749305', '00000000-0000-0000-0000-000003749623')
$q$), 'This dog was moved here from that class. Use Move back instead.');
RESET ROLE;

-- The dog is entered in class 05 again, so the earlier move cannot be undone.
SET LOCAL ROLE service_role;
SELECT pg_temp.expect('new entry in the class the dog left', pg_temp.try_put(24, 2, 5, 'confirmed'), 'ok');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT pg_temp.expect('move back is refused in plain words', pg_temp.try($q$
  SELECT public.reverse_move_up_entry('00000000-0000-0000-0000-000003749622')
$q$), 'This dog has a newer entry in the original class, so it cannot be moved back.');
RESET ROLE;

ROLLBACK;
