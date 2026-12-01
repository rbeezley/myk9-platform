-- Behavioral test for 20261201033900_myk9_2644_accepts_day_of_entries.sql (MYK9-2644).
--
-- A show with shows.accepts_day_of_entries = false takes no day-of entries, so
-- `submit_show_entries` must record and price a late desk entry as a PRE-entry:
-- entries.is_day_of_show = false and the pre-entry fee, in the same windows where an
-- ordinary show records true and the day-of fee.
--
-- Cases (each its own show; `now()` cannot move, so windows are relative to today; trials are
-- pinned to UTC so the rule's "today" is exactly the anchor the fixtures are built from):
--   1. THE REPRODUCTION. Switch off, show running today, entries closed a week ago, a
--      secretary keys a mail-in: false and 30.00. Before this migration: true and 35.00.
--   2. Switch off, the day after close, a month before the show: false and 30.00.
--   3. CONTROL. Switch ON, same window as case 1: true and 35.00. Without it cases 1 and 2
--      would pass for a function that never says day-of.
--   4. Switch off, entries still open: false and 30.00 (a genuine pre-entry is unaffected).
--   5. The CHECK: turning the switch off while a day-of fee is stored raises 23514, and
--      clearing the fee in the same UPDATE is accepted.
--
-- Run against a database where all migrations are applied:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -f supabase/tests/myk9_2644_accepts_day_of_entries_test.sql
-- All fixtures roll back. Runs only in CI (there is no local Postgres here).

BEGIN;

-- Exercises the online-entries-ON path (see submit_entries_day_of_show_flag_test.sql);
-- transaction-local, restored by the ROLLBACK.
ALTER TABLE public.shows ALTER COLUMN online_entries_enabled SET DEFAULT true;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000000264410', 'MYK9-2644 Test Club');

-- `start_date` and `entry_close_date` are timestamptz stored at midnight UTC, so every fixture
-- date is built `::timestamp AT TIME ZONE 'UTC'`, never `::timestamptz`.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date,
                          accept_check_payments, accept_cash_payments,
                          pre_entry_fee, day_of_show_fee, accepts_day_of_entries)
SELECT v.id, v.name, 'UKC',
       (today + v.start_offset)::timestamp AT TIME ZONE 'UTC',
       (today + v.start_offset)::timestamp AT TIME ZONE 'UTC',
       '00000000-0000-0000-0000-000000264410', 'published',
       (today - 60)::timestamp AT TIME ZONE 'UTC',
       (today + v.close_offset)::timestamp AT TIME ZONE 'UTC',
       -- shows_no_day_of_fee_when_pre_entry_only: a show with the switch off holds no day-of fee.
       true, true, 30, CASE WHEN v.accepts THEN 35 END, v.accepts
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES
       -- id, name, start offset, close offset, accepts day-of entries
       ('00000000-0000-0000-0000-000000264411'::uuid, 'MYK9-2644 Case 1 off, show day, closed', 0,  -7, false),
       ('00000000-0000-0000-0000-000000264412'::uuid, 'MYK9-2644 Case 2 off, closed yesterday', 30, -1, false),
       ('00000000-0000-0000-0000-000000264413'::uuid, 'MYK9-2644 Case 3 on, show day, closed',  0,  -7, true),
       ('00000000-0000-0000-0000-000000264414'::uuid, 'MYK9-2644 Case 4 off, entries open',     30, 10, false)
     ) AS v(id, name, start_offset, close_offset, accepts);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
SELECT
  ('00000000-0000-0000-0000-00000026442' || suffix)::uuid,
  ('00000000-0000-0000-0000-00000026441' || suffix)::uuid,
  'MYK9-2644 Trial ' || suffix,
  ((now() AT TIME ZONE 'UTC')::date + offset_days),
  'UKC', 'Nosework', 'UTC'
FROM (VALUES ('1', 0), ('2', 30), ('3', 0), ('4', 30)) AS t(suffix, offset_days);

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee)
SELECT
  ('00000000-0000-0000-0000-00000026443' || suffix)::uuid,
  ('00000000-0000-0000-0000-00000026442' || suffix)::uuid,
  'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30
FROM (VALUES ('1'), ('2'), ('3'), ('4')) AS c(suffix);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000000264401', 'MYK9-2644', 'Exhibitor', 'myk9-2644-exhibitor@example.test'),
  ('00000000-0000-0000-0000-000000264402', 'MYK9-2644', 'Secretary', 'myk9-2644-secretary@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000264471', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2644-exhibitor@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000264472', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2644-secretary@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

UPDATE public.people
SET auth_user_id = fixture.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000000264401'::uuid, '00000000-0000-0000-0000-000000264471'::uuid),
  ('00000000-0000-0000-0000-000000264402'::uuid, '00000000-0000-0000-0000-000000264472'::uuid)
) AS fixture(person_id, auth_id)
WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000000264402', roles.id,
       '00000000-0000-0000-0000-000000264410', true,
       '00000000-0000-0000-0000-000000264472'
FROM public.roles WHERE roles.name = 'secretary';

-- `handle_new_user` adopts the pre-seeded people row BY EMAIL and creates the exhibitor profile.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.exhibitor_profiles
    WHERE person_id = '00000000-0000-0000-0000-000000264401'
      AND auth_user_id = '00000000-0000-0000-0000-000000264471'
  ) THEN
    RAISE EXCEPTION
      'FIXTURE handle_new_user did not create the exhibitor profile, every case below would fail for the wrong reason';
  END IF;
END;
$$;

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES ('00000000-0000-0000-0000-000000264451', 'MYK9-2644 Dog One', 'Uno', 'Beagle', 'active',
        '00000000-0000-0000-0000-000000264401');

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES ('00000000-0000-0000-0000-000000264451', 'UKC', 'UKC26440001', true);

INSERT INTO public.enrollments (id, show_id, handler_id)
SELECT
  ('00000000-0000-0000-0000-00000026445' || suffix)::uuid,
  ('00000000-0000-0000-0000-00000026441' || suffix)::uuid,
  '00000000-0000-0000-0000-000000264401'
FROM (VALUES ('1'), ('2'), ('3'), ('4')) AS e(suffix);

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  secretary_auth CONSTANT uuid := '00000000-0000-0000-0000-000000264472';
  expectation    record;
  result         jsonb;
  entry_id       uuid;
  got_flag       boolean;
  got_fee        numeric;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', secretary_auth::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', secretary_auth, 'role', 'authenticated')::text, true);

  FOR expectation IN
    SELECT *
    FROM (VALUES
      ('1', 'switch off, show day, entries closed a week ago', false, 30::numeric, 3000),
      ('2', 'switch off, the day after entries closed',        false, 30::numeric, 3000),
      ('3', 'switch ON, show day, entries closed (control)',    true,  35::numeric, 3500),
      ('4', 'switch off, entries still open',                  false, 30::numeric, 3000)
    ) AS cases(suffix, label, want_flag, want_fee, client_cents)
    ORDER BY suffix
  LOOP
    result := public.submit_show_entries(
      ('00000000-0000-0000-0000-00000026441' || expectation.suffix)::uuid,
      ('00000000-0000-0000-0000-00000026445' || expectation.suffix)::uuid,
      jsonb_build_array(jsonb_build_object(
        'dog_id', '00000000-0000-0000-0000-000000264451'::uuid,
        'class_id', ('00000000-0000-0000-0000-00000026443' || expectation.suffix)::uuid,
        'handler_name', 'MYK9-2644 Exhibitor',
        'client_fee_cents', expectation.client_cents)),
      ('00000000-0000-0000-0000-00000026449' || expectation.suffix)::uuid,
      'secretary_paid');

    IF jsonb_array_length(result->'entries') <> 1 THEN
      RAISE EXCEPTION 'FAIL case % (%) committed no entry: %',
        expectation.suffix, expectation.label, result;
    END IF;

    entry_id := (result->'entries'->0->>'entry_id')::uuid;
    SELECT e.is_day_of_show, e.entry_fee INTO got_flag, got_fee
    FROM public.entries e WHERE e.id = entry_id;

    IF got_flag IS DISTINCT FROM expectation.want_flag THEN
      RAISE EXCEPTION 'FAIL case % (%): is_day_of_show = % (expected %)',
        expectation.suffix, expectation.label, got_flag, expectation.want_flag;
    END IF;
    IF got_fee <> expectation.want_fee THEN
      RAISE EXCEPTION 'FAIL case % (%): entry_fee = % (expected %)',
        expectation.suffix, expectation.label, got_fee, expectation.want_fee;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS myk9_2644_accepts_day_of_entries_test';
END;
$$;

RESET ROLE;

DO $$
BEGIN
  BEGIN
    UPDATE public.shows
       SET accepts_day_of_entries = false
     WHERE id = '00000000-0000-0000-0000-000000264413'; -- case 3: switch on, fee 35
    RAISE EXCEPTION 'FAIL case 5: switch off with a day-of fee stored was accepted';
  EXCEPTION WHEN check_violation THEN
    NULL; -- 23514, as required
  END;

  UPDATE public.shows
     SET accepts_day_of_entries = false, day_of_show_fee = NULL
   WHERE id = '00000000-0000-0000-0000-000000264413';
  RAISE NOTICE 'PASS case 5 shows_no_day_of_fee_when_pre_entry_only';
END;
$$;

ROLLBACK;
