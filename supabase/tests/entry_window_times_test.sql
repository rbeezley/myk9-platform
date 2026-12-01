-- Behavioral test for 20261201231700_myk9_2675_entry_window_times.sql (MYK9-2675, phase 1 of
-- docs/plan-entry-window-times.md, section 8).
--
-- Entries open and close at a TIME in the show's timezone. `private.show_entry_window` resolves
-- the stored day plus the wall-clock time to two instants:
--     opens_at  = (open day  + open time)  AT TIME ZONE <show zone>
--     closes_at = (close day + close time) AT TIME ZONE <show zone> + 1 minute
-- so a displayed 5:00 PM close accepts through 17:00:59 and refuses from 17:01:00.
--
-- `now()` cannot be moved inside a transaction, so the live cases (an exhibitor submitting, an
-- exhibitor changing a jump height or asking for a class change) place each show's window
-- relative to the CURRENT minute in the show's own zone instead: `base` is now() in that zone cut
-- to the minute, the window opens at base + open_off minutes and the displayed close is base +
-- close_off minutes. Because base <= now() < base + 1 minute, a displayed close of `base` is
-- still open (it accepts through its :59) and a displayed close of `base - 1 minute` is closed;
-- an opening at `base` has opened and an opening at `base + 1 minute` has not. That is exactly the
-- 5:00 PM / 5:01 PM and 7:59 AM / 8:00 AM boundary, whatever time CI runs. The instants of the
-- fixed calendar cases (Los Angeles across UTC midnight, both DST transitions) are asserted
-- directly on the function.
--
-- Cases:
--   0. Wiring: the two columns, their defaults and types, the column grants, and that no API role
--      can call the private function.
--   1. The function's instants: Chicago and Los Angeles (a 5:00 PM close lands on the next UTC
--      day), the fall-back 1:30 AM close (07:31 UTC, after the SECOND 1:30), the spring-forward
--      2:30 AM close (08:31 UTC), the whole-day defaults (next local midnight), a show with no
--      trial (America/New_York), NULL dates and NULL times.
--   2. submit_show_entries as an exhibitor (live cases in Phoenix and Honolulu, zones with no DST,
--      so a repeated fall-back hour cannot misplace a relative minute): opens at the opening minute and not a minute before;
--      accepts through the closing minute and refuses the minute after; in Phoenix and in
--      Honolulu; and a backfilled (00:00 / 23:59) show behaves as the whole-day rule did.
--   3. Fee and stored day-of flag, asserted together (owner decision D1 (b), 2026-12-01: day-of
--      keeps today's calendar-day rule exactly): a show closing on its first trial day, a show
--      with no close date, an OFFICIAL's entry after the closing moment on the close day (pre-entry
--      fee, flag false, accepted; the exhibitor is refused), the day after the close day, and a
--      plain open show.
--   4. Entry changes at the closing minute and the minute after, with and without
--      allow_class_changes_after_close, and the backfilled show unchanged.
--   5. The publish gate on the PROPOSED row: a same-day window with the open before the close
--      publishes, the reverse is refused (and listed by show_publish_blockers), a time-only edit
--      of a published show is refused when it closes before it opens, and create_show_with_children
--      refuses the reverse BEFORE INSERT (no stored row exists) and stores the times it is given.
--
-- Run against a database where all migrations are applied:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/entry_window_times_test.sql
-- All fixtures roll back.

BEGIN;

-- ---------------------------------------------------------------------------
-- Helpers (session-local)
-- ---------------------------------------------------------------------------
-- Ids: 00002675 + kind (2 digits) + n (2 digits).
CREATE FUNCTION pg_temp.uid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-00002675' || lpad(kind::text, 2, '0') || lpad(n::text, 2, '0'))::uuid
$$;

-- Run one SELECT and say how it ended: 'ok|<the value it returned>', or 'SQLSTATE|message|hint'.
CREATE FUNCTION pg_temp.attempt(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_message text;
  v_hint text;
  v_out text;
BEGIN
  EXECUTE p_sql INTO v_out;
  RETURN 'ok|' || coalesce(v_out, '');
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT, v_hint = PG_EXCEPTION_HINT;
  RETURN v_state || '|' || v_message || '|' || coalesce(v_hint, '');
END;
$$;

-- A published show (or a draft) with one trial in p_tz and three classes
-- (kind 03 Novice, 04 Advanced, 05 Excellent). The dates are days (stored as midnight UTC, the way
-- the app stores them) and the times are wall-clock; NULL times take the whole-day defaults.
-- With p_entries, the exhibitor's dog is also entered in class 03 (jump height) and class 05
-- (class change), both confirmed.
CREATE FUNCTION pg_temp.mk_show(
  p_n int, p_tz text,
  p_open_day date, p_open_time time, p_close_day date, p_close_time time,
  p_start date,
  p_allow_after_close boolean DEFAULT true,
  p_entries boolean DEFAULT false,
  p_status text DEFAULT 'published'
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                            entry_open_date, entry_open_time, entry_close_date, entry_close_time,
                            accept_check_payments, accept_cash_payments, pre_entry_fee,
                            day_of_show_fee, allow_class_changes_after_close,
                            publishes_own_premium)
  VALUES (pg_temp.uid(1, p_n), 'MYK9-2675 Show ' || p_n, 'UKC',
          p_start::timestamp AT TIME ZONE 'UTC', p_start::timestamp AT TIME ZONE 'UTC',
          pg_temp.uid(90, 1), p_status,
          p_open_day::timestamp AT TIME ZONE 'UTC', COALESCE(p_open_time, TIME '00:00'),
          p_close_day::timestamp AT TIME ZONE 'UTC', COALESCE(p_close_time, TIME '23:59'),
          true, true, 30, 35, p_allow_after_close, true);

  INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
  VALUES (pg_temp.uid(2, p_n), pg_temp.uid(1, p_n), 'MYK9-2675 Trial ' || p_n, p_start,
          'UKC', 'Nosework', p_tz);

  INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee)
  VALUES
    (pg_temp.uid(3, p_n), pg_temp.uid(2, p_n), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30),
    (pg_temp.uid(4, p_n), pg_temp.uid(2, p_n), 'Interior Advanced A', 'Interior', 'Advanced', 'upcoming', 'manual', 30),
    (pg_temp.uid(5, p_n), pg_temp.uid(2, p_n), 'Interior Excellent A', 'Interior', 'Excellent', 'upcoming', 'manual', 30);

  INSERT INTO public.enrollments (id, show_id, handler_id)
  VALUES (pg_temp.uid(6, p_n), pg_temp.uid(1, p_n), pg_temp.uid(91, 1));

  IF p_entries THEN
    INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, handler_id,
                                entry_status, payment_status, entry_fee, check_in_status, jump_height)
    VALUES
      (pg_temp.uid(8, p_n), pg_temp.uid(93, 1), pg_temp.uid(3, p_n), pg_temp.uid(1, p_n),
       pg_temp.uid(2, p_n), pg_temp.uid(91, 1), 'confirmed', 'pending', 30, 'no-status', '8"'),
      (pg_temp.uid(9, p_n), pg_temp.uid(93, 1), pg_temp.uid(5, p_n), pg_temp.uid(1, p_n),
       pg_temp.uid(2, p_n), pg_temp.uid(91, 1), 'confirmed', 'pending', 30, 'no-status', '8"');
  END IF;
END;
$$;

-- The live exhibitor cases, minute offsets from the current minute in the show's zone.
CREATE FUNCTION pg_temp.minute_cases()
RETURNS TABLE (n int, label text, tz text, open_off int, close_off int, expect text)
LANGUAGE sql IMMUTABLE AS $$
  SELECT * FROM (VALUES
    (1, 'Phoenix: opens this minute',               'America/Phoenix',     0,  120, 'ok'),
    (2, 'Phoenix: opens next minute (one short)',   'America/Phoenix',     1,  120, 'not_opened'),
    (3, 'Phoenix: closing minute still accepts',    'America/Phoenix',  -120,    0, 'ok'),
    (4, 'Phoenix: minute after the close refuses',  'America/Phoenix',  -120,   -1, 'closed'),
    (5, 'Honolulu: opens this minute',           'Pacific/Honolulu', 0,  120, 'ok'),
    (6, 'Honolulu: opens next minute',           'Pacific/Honolulu', 1,  120, 'not_opened'),
    (7, 'Honolulu: closing minute still accepts','Pacific/Honolulu', -120, 0, 'ok'),
    (8, 'Honolulu: minute after the close',      'Pacific/Honolulu', -120, -1, 'closed')
  ) AS v(n, label, tz, open_off, close_off, expect)
$$;

-- Backfilled-style shows (default 00:00 / 23:59), day offsets from today in Chicago: the
-- whole-day rule exactly as it was.
CREATE FUNCTION pg_temp.whole_day_cases()
RETURNS TABLE (n int, label text, open_day_off int, close_day_off int, expect text)
LANGUAGE sql IMMUTABLE AS $$
  SELECT * FROM (VALUES
    (11, 'whole day: opened days ago, closes today',  -5,   0, 'ok'),
    (12, 'whole day: closed yesterday',              -10,  -1, 'closed'),
    (13, 'whole day: opens tomorrow',                  1,  10, 'not_opened')
  ) AS v(n, label, open_day_off, close_day_off, expect)
$$;

-- ---------------------------------------------------------------------------
-- 0. Wiring
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF (SELECT format_type(a.atttypid, a.atttypmod) || '/' || a.attnotnull::text || '/' || pg_get_expr(d.adbin, d.adrelid)
        FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.shows'::regclass AND a.attname = 'entry_open_time')
     IS DISTINCT FROM 'time without time zone/true/''00:00:00''::time without time zone' THEN
    RAISE EXCEPTION 'FAIL 0 entry_open_time is not time NOT NULL DEFAULT 00:00';
  END IF;
  IF (SELECT format_type(a.atttypid, a.atttypmod) || '/' || a.attnotnull::text || '/' || pg_get_expr(d.adbin, d.adrelid)
        FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.shows'::regclass AND a.attname = 'entry_close_time')
     IS DISTINCT FROM 'time without time zone/true/''23:59:00''::time without time zone' THEN
    RAISE EXCEPTION 'FAIL 0 entry_close_time is not time NOT NULL DEFAULT 23:59';
  END IF;

  -- The public page reads the times (anon and signed-in); neither role gains a write it lacked.
  IF NOT has_column_privilege('anon', 'public.shows', 'entry_open_time', 'SELECT')
     OR NOT has_column_privilege('anon', 'public.shows', 'entry_close_time', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.shows', 'entry_open_time', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.shows', 'entry_close_time', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL 0 anon or authenticated cannot read an entry time column';
  END IF;
  IF has_column_privilege('anon', 'public.shows', 'entry_open_time', 'UPDATE')
     OR has_column_privilege('anon', 'public.shows', 'entry_close_time', 'UPDATE')
     OR has_column_privilege('anon', 'public.shows', 'entry_open_time', 'INSERT')
     OR has_column_privilege('anon', 'public.shows', 'entry_close_time', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL 0 anon can write an entry time column';
  END IF;

  IF to_regprocedure('private.show_entry_window(uuid, timestamptz, time, timestamptz, time)') IS NULL THEN
    RAISE EXCEPTION 'FAIL 0 private.show_entry_window is missing';
  END IF;
  IF has_function_privilege('anon', 'private.show_entry_window(uuid, timestamptz, time, timestamptz, time)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.show_entry_window(uuid, timestamptz, time, timestamptz, time)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 0 an API role can execute private.show_entry_window';
  END IF;
  RAISE NOTICE 'PASS 0 columns, defaults, column grants and the private function';
END;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures (plain postgres session; the publish gate carves it out)
-- ---------------------------------------------------------------------------
-- A demo club is exempt from the payouts line; it is approved, so a publish reaches the window.
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.uid(90, 1), 'MYK9-2675 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.uid(90, 1);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  (pg_temp.uid(91, 1), 'MYK9-2675', 'Exhibitor', 'myk9-2675-exhibitor@example.test'),
  (pg_temp.uid(91, 2), 'MYK9-2675', 'Secretary', 'myk9-2675-secretary@example.test'),
  (pg_temp.uid(91, 3), 'MYK9-2675', 'ClubAdmin', 'myk9-2675-admin@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  (pg_temp.uid(92, 1), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-2675-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.uid(92, 2), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-2675-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.uid(92, 3), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-2675-admin@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

UPDATE public.people SET auth_user_id = pg_temp.uid(92, 1) WHERE id = pg_temp.uid(91, 1);
UPDATE public.people SET auth_user_id = pg_temp.uid(92, 2) WHERE id = pg_temp.uid(91, 2);
UPDATE public.people SET auth_user_id = pg_temp.uid(92, 3) WHERE id = pg_temp.uid(91, 3);

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.uid(91, 2), roles.id, pg_temp.uid(90, 1), true, pg_temp.uid(92, 2)
  FROM public.roles WHERE roles.name = 'secretary';
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.uid(91, 3), roles.id, pg_temp.uid(90, 1), true, pg_temp.uid(92, 3)
  FROM public.roles WHERE roles.name = 'club_admin';

-- `handle_new_user` adopts the pre-seeded people row by email and creates the exhibitor profile;
-- assert it did, or every exhibitor case below fails for the wrong reason.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.exhibitor_profiles
     WHERE person_id = pg_temp.uid(91, 1) AND auth_user_id = pg_temp.uid(92, 1)
  ) THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not create the exhibitor profile';
  END IF;
END;
$$;

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.uid(93, 1), 'MYK9-2675 Dog', 'Uno', 'Beagle', 'active', pg_temp.uid(91, 1));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.uid(93, 1), 'UKC', 'UKC26750001', true);

-- ---------------------------------------------------------------------------
-- 1. The function's instants (plain postgres session; the function is private)
-- ---------------------------------------------------------------------------
-- 61 Chicago, 62 Los Angeles, 63 no trial at all (the America/New_York default).
SELECT pg_temp.mk_show(61, 'America/Chicago', DATE '2027-07-01', TIME '08:00', DATE '2027-07-01', TIME '17:00', DATE '2027-08-01');
SELECT pg_temp.mk_show(62, 'America/Los_Angeles', DATE '2027-07-01', TIME '09:00', DATE '2027-07-01', TIME '17:00', DATE '2027-08-01');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES (pg_temp.uid(1, 63), 'MYK9-2675 No Trial Show', 'UKC',
        TIMESTAMPTZ '2027-08-01 00:00+00', TIMESTAMPTZ '2027-08-01 00:00+00', pg_temp.uid(90, 1), 'draft');

DO $$
DECLARE
  w record;
  c_day CONSTANT timestamptz := TIMESTAMPTZ '2027-07-01 00:00+00';
BEGIN
  -- Chicago, daylight time (UTC-5): 8:00 AM opens at 13:00 UTC; a 5:00 PM close plus its minute.
  SELECT * INTO w FROM private.show_entry_window(pg_temp.uid(1, 61), c_day, TIME '08:00', c_day, TIME '17:00');
  IF w.opens_at IS DISTINCT FROM TIMESTAMPTZ '2027-07-01 13:00+00'
     OR w.closes_at IS DISTINCT FROM TIMESTAMPTZ '2027-07-01 22:01+00' THEN
    RAISE EXCEPTION 'FAIL 1a Chicago 8:00 AM / 5:00 PM resolved to % / %', w.opens_at, w.closes_at;
  END IF;
  -- 5:00:59 PM is open, 5:01:00 PM is closed: the boundary is the minute, not the midnight.
  IF NOT (TIMESTAMPTZ '2027-07-01 22:00:59+00' < w.closes_at) OR NOT (TIMESTAMPTZ '2027-07-01 22:01:00+00' >= w.closes_at) THEN
    RAISE EXCEPTION 'FAIL 1a the close boundary is not 17:00:59 / 17:01:00';
  END IF;

  -- Los Angeles, daylight time (UTC-7): 5:00 PM is already the NEXT day in UTC.
  SELECT * INTO w FROM private.show_entry_window(pg_temp.uid(1, 62), c_day, TIME '09:00', c_day, TIME '17:00');
  IF w.opens_at IS DISTINCT FROM TIMESTAMPTZ '2027-07-01 16:00+00'
     OR w.closes_at IS DISTINCT FROM TIMESTAMPTZ '2027-07-02 00:01+00' THEN
    RAISE EXCEPTION 'FAIL 1b Los Angeles 9:00 AM / 5:00 PM resolved to % / %', w.opens_at, w.closes_at;
  END IF;

  -- Fall back, Chicago 2027-11-07: 1:30 AM happens twice. The repeated time takes the offset after
  -- the change (UTC-6), so the close is the SECOND 1:30 (07:30 UTC) plus its minute, and the first
  -- 1:45 AM (06:45 UTC) is still open.
  SELECT * INTO w FROM private.show_entry_window(pg_temp.uid(1, 61), TIMESTAMPTZ '2027-11-07 00:00+00', TIME '00:00',
                                                 TIMESTAMPTZ '2027-11-07 00:00+00', TIME '01:30');
  IF w.closes_at IS DISTINCT FROM TIMESTAMPTZ '2027-11-07 07:31+00' THEN
    RAISE EXCEPTION 'FAIL 1c fall-back 1:30 AM close resolved to % (expected 07:31 UTC)', w.closes_at;
  END IF;
  IF NOT (TIMESTAMPTZ '2027-11-07 06:45+00' < w.closes_at) OR NOT (TIMESTAMPTZ '2027-11-07 07:31+00' >= w.closes_at) THEN
    RAISE EXCEPTION 'FAIL 1c fall-back: not open at the first 1:45 AM or not closed at 07:31 UTC';
  END IF;

  -- Spring forward, Chicago 2027-03-14: 2:30 AM does not exist. It takes the offset before the
  -- change (UTC-6): 08:30 UTC (which the clock shows as 3:30 AM), so the window is not shortened.
  SELECT * INTO w FROM private.show_entry_window(pg_temp.uid(1, 61), TIMESTAMPTZ '2027-03-14 00:00+00', TIME '00:00',
                                                 TIMESTAMPTZ '2027-03-14 00:00+00', TIME '02:30');
  IF w.closes_at IS DISTINCT FROM TIMESTAMPTZ '2027-03-14 08:31+00' THEN
    RAISE EXCEPTION 'FAIL 1d spring-forward 2:30 AM close resolved to % (expected 08:31 UTC)', w.closes_at;
  END IF;
  IF NOT (TIMESTAMPTZ '2027-03-14 08:29+00' < w.closes_at) OR NOT (TIMESTAMPTZ '2027-03-14 08:31+00' >= w.closes_at) THEN
    RAISE EXCEPTION 'FAIL 1d spring-forward: not open at 08:29 UTC or not closed at 08:31 UTC';
  END IF;

  -- The whole-day defaults are the old rule: opens at local midnight, closes at the NEXT local
  -- midnight (23:59 plus the minute).
  SELECT * INTO w FROM private.show_entry_window(pg_temp.uid(1, 61), c_day, TIME '00:00', c_day, TIME '23:59');
  IF w.opens_at IS DISTINCT FROM TIMESTAMPTZ '2027-07-01 05:00+00'
     OR w.closes_at IS DISTINCT FROM TIMESTAMPTZ '2027-07-02 05:00+00' THEN
    RAISE EXCEPTION 'FAIL 1e whole-day defaults resolved to % / %', w.opens_at, w.closes_at;
  END IF;
  -- NULL times take those same defaults.
  SELECT * INTO w FROM private.show_entry_window(pg_temp.uid(1, 61), c_day, NULL, c_day, NULL);
  IF w.opens_at IS DISTINCT FROM TIMESTAMPTZ '2027-07-01 05:00+00'
     OR w.closes_at IS DISTINCT FROM TIMESTAMPTZ '2027-07-02 05:00+00' THEN
    RAISE EXCEPTION 'FAIL 1e NULL times did not take the defaults: % / %', w.opens_at, w.closes_at;
  END IF;

  -- No trial: America/New_York (January: UTC-5), 5:00 PM close.
  SELECT * INTO w FROM private.show_entry_window(pg_temp.uid(1, 63), TIMESTAMPTZ '2027-01-15 00:00+00', TIME '08:00',
                                                 TIMESTAMPTZ '2027-01-15 00:00+00', TIME '17:00');
  IF w.opens_at IS DISTINCT FROM TIMESTAMPTZ '2027-01-15 13:00+00'
     OR w.closes_at IS DISTINCT FROM TIMESTAMPTZ '2027-01-15 22:01+00' THEN
    RAISE EXCEPTION 'FAIL 1f a show with no trial did not use America/New_York: % / %', w.opens_at, w.closes_at;
  END IF;

  -- A missing date is a missing side, not an error.
  SELECT * INTO w FROM private.show_entry_window(pg_temp.uid(1, 61), NULL, TIME '08:00', NULL, TIME '17:00');
  IF w.opens_at IS NOT NULL OR w.closes_at IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL 1g NULL dates resolved to % / %', w.opens_at, w.closes_at;
  END IF;

  RAISE NOTICE 'PASS 1 instants: Chicago, Los Angeles across UTC midnight, both DST transitions, defaults, no trial, NULLs';
END;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures for sections 2 to 4
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  c record;
  base timestamp;
  o timestamp;
  cl timestamp;
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_tz text;
  v_today_tz date;
BEGIN
  -- 2: the minute cases (shows 1 to 8) and the whole-day cases (11 to 13).
  FOR c IN SELECT * FROM pg_temp.minute_cases() LOOP
    base := date_trunc('minute', now() AT TIME ZONE c.tz);
    o := base + make_interval(mins => c.open_off);
    cl := base + make_interval(mins => c.close_off);
    PERFORM pg_temp.mk_show(c.n, c.tz, o::date, o::time, cl::date, cl::time, base::date + 30);
  END LOOP;
  FOR c IN SELECT * FROM pg_temp.whole_day_cases() LOOP
    PERFORM pg_temp.mk_show(c.n, 'America/Chicago', v_today + c.open_day_off, NULL,
                            v_today + c.close_day_off, NULL, v_today + 30);
  END LOOP;

  -- 3: fee and flag. 21 closes on its first trial day, 22 has no close date and starts today,
  -- 23 is past its closing MOMENT on the close day (a zone where it is not just after midnight,
  -- so "00:00 on today" is surely behind us), 24 closed yesterday, 25 is an ordinary open show.
  SELECT z INTO v_tz
    FROM unnest(ARRAY['America/Phoenix', 'Pacific/Honolulu', 'Asia/Kolkata']) AS z
   WHERE (now() AT TIME ZONE z)::time >= TIME '00:05'
   ORDER BY z LIMIT 1;
  v_today_tz := (now() AT TIME ZONE v_tz)::date;
  PERFORM pg_temp.mk_show(21, 'America/Chicago', v_today - 10, NULL, v_today, NULL, v_today);
  PERFORM pg_temp.mk_show(22, 'America/Chicago', v_today - 10, NULL, NULL, NULL, v_today);
  PERFORM pg_temp.mk_show(23, v_tz, v_today_tz - 10, NULL, v_today_tz, TIME '00:00', v_today_tz + 30);
  PERFORM pg_temp.mk_show(24, 'America/Chicago', v_today - 10, NULL, v_today - 1, NULL, v_today + 30);
  PERFORM pg_temp.mk_show(25, 'America/Chicago', v_today - 10, NULL, v_today, NULL, v_today + 30);

  -- 4: entry changes (each with its two entries). 31 closing minute, club setting off; 32 minute
  -- after the close, setting off; 33 minute after, setting on; 34 and 35 whole-day shows
  -- (closes today / closed yesterday), setting off.
  base := date_trunc('minute', now() AT TIME ZONE 'America/Phoenix');
  cl := base;
  PERFORM pg_temp.mk_show(31, 'America/Phoenix', (base - interval '2 hours')::date, (base - interval '2 hours')::time,
                          cl::date, cl::time, v_today + 30, false, true);
  cl := base - interval '1 minute';
  PERFORM pg_temp.mk_show(32, 'America/Phoenix', (base - interval '2 hours')::date, (base - interval '2 hours')::time,
                          cl::date, cl::time, v_today + 30, false, true);
  PERFORM pg_temp.mk_show(33, 'America/Phoenix', (base - interval '2 hours')::date, (base - interval '2 hours')::time,
                          cl::date, cl::time, v_today + 30, true, true);
  PERFORM pg_temp.mk_show(34, 'America/Chicago', v_today - 10, NULL, v_today, NULL, v_today + 30, false, true);
  PERFORM pg_temp.mk_show(35, 'America/Chicago', v_today - 10, NULL, v_today - 1, NULL, v_today + 30, false, true);

  -- 5: publish gate. Same-day windows on one day. 41 draft 9:00-5:00 PM (valid), 42 draft
  -- 5:00 PM-9:00 (reversed), 43 already published 9:00-5:00 PM, 44 draft reversed (stays savable).
  PERFORM pg_temp.mk_show(41, 'America/Chicago', current_date + 5, TIME '09:00', current_date + 5, TIME '17:00', current_date + 10, true, false, 'draft');
  PERFORM pg_temp.mk_show(42, 'America/Chicago', current_date + 5, TIME '17:00', current_date + 5, TIME '09:00', current_date + 10, true, false, 'draft');
  PERFORM pg_temp.mk_show(43, 'America/Chicago', current_date + 5, TIME '09:00', current_date + 5, TIME '17:00', current_date + 10, true, false, 'published');
  PERFORM pg_temp.mk_show(44, 'America/Chicago', current_date + 5, TIME '17:00', current_date + 5, TIME '09:00', current_date + 10, true, false, 'draft');
END;
$$;

-- A show inserted with no times at all reads the whole-day defaults, as every existing show did.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES (pg_temp.uid(1, 70), 'MYK9-2675 Backfill Show', 'UKC', now(), now(), pg_temp.uid(90, 1), 'draft');
DO $$
BEGIN
  IF (SELECT entry_open_time::text || '/' || entry_close_time::text FROM public.shows
       WHERE id = pg_temp.uid(1, 70)) IS DISTINCT FROM '00:00:00/23:59:00' THEN
    RAISE EXCEPTION 'FAIL 0 a show with no times did not take 00:00 / 23:59';
  END IF;
  RAISE NOTICE 'PASS 0 a backfilled show holds 00:00 / 23:59';
END;
$$;

SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------
-- 2. submit_show_entries as the exhibitor: the opening and closing minute
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  exhibitor_auth CONSTANT uuid := pg_temp.uid(92, 1);
  c record;
  v_outcome text;
  v_got text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', exhibitor_auth::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', exhibitor_auth, 'role', 'authenticated')::text, true);

  FOR c IN
    SELECT m.n, m.label, m.expect FROM pg_temp.minute_cases() m
    UNION ALL
    SELECT w.n, w.label, w.expect FROM pg_temp.whole_day_cases() w
    ORDER BY n
  LOOP
    v_outcome := pg_temp.attempt(format(
      'SELECT public.submit_show_entries(%L, %L, %L::jsonb, %L, ''check'')',
      pg_temp.uid(1, c.n), pg_temp.uid(6, c.n),
      jsonb_build_array(jsonb_build_object(
        'dog_id', pg_temp.uid(93, 1), 'class_id', pg_temp.uid(3, c.n),
        'handler_name', 'MYK9-2675 Exhibitor', 'client_fee_cents', 3000))::text,
      pg_temp.uid(7, c.n)));
    v_got := CASE
      WHEN v_outcome LIKE 'ok|%' THEN 'ok'
      WHEN v_outcome LIKE '42501|entry period has not opened%' THEN 'not_opened'
      WHEN v_outcome LIKE '42501|entry period has closed%' THEN 'closed'
      ELSE v_outcome
    END;
    IF v_got IS DISTINCT FROM c.expect THEN
      RAISE EXCEPTION 'FAIL 2 case % (%): expected %, got %', c.n, c.label, c.expect, v_got;
    END IF;

    -- An accepted case must have CREATED the entry: one entry in the returned result, and a
    -- persisted row for this dog and class. A refused case must have written nothing.
    IF v_got = 'ok' THEN
      IF jsonb_array_length(substr(v_outcome, 4)::jsonb->'entries') <> 1 THEN
        RAISE EXCEPTION 'FAIL 2 case % (%): accepted but returned no created entry: %', c.n, c.label, v_outcome;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.entries e
         WHERE e.id = (substr(v_outcome, 4)::jsonb->'entries'->0->>'entry_id')::uuid
           AND e.show_id = pg_temp.uid(1, c.n)
           AND e.class_id = pg_temp.uid(3, c.n)
           AND e.dog_id = pg_temp.uid(93, 1)
           AND e.deleted_at IS NULL
      ) THEN
        RAISE EXCEPTION 'FAIL 2 case % (%): accepted but no entries row exists for the dog and class', c.n, c.label;
      END IF;
    ELSIF EXISTS (
      SELECT 1 FROM public.entries e
       WHERE e.class_id = pg_temp.uid(3, c.n) AND e.dog_id = pg_temp.uid(93, 1)
    ) THEN
      RAISE EXCEPTION 'FAIL 2 case % (%): refused but an entry was written', c.n, c.label;
    END IF;
  END LOOP;

  RAISE NOTICE 'PASS 2 exhibitor entry: the opening and closing minute, Phoenix and Honolulu, whole-day shows unchanged';
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Fee and stored day-of flag together (D1 (b): the calendar-day rule is untouched)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  secretary_auth CONSTANT uuid := pg_temp.uid(92, 2);
  c record;
  result jsonb;
  got_flag boolean;
  got_fee numeric;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', secretary_auth::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', secretary_auth, 'role', 'authenticated')::text, true);

  FOR c IN
    SELECT * FROM (VALUES
      (21, 'closes on its first trial day, entry that morning (start-date branch)', true,  35::numeric, 3500),
      (22, 'no close date, on its start date (start-date fallback)',               true,  35::numeric, 3500),
      (23, 'official after the closing moment on the close day, before the start', false, 30::numeric, 3000),
      (24, 'the day after the close day, before the start',                        true,  35::numeric, 3500),
      (25, 'open, closes today at 11:59 PM, before the start',                     false, 30::numeric, 3000)
    ) AS v(n, label, want_flag, want_fee, client_cents)
    ORDER BY n
  LOOP
    result := public.submit_show_entries(
      pg_temp.uid(1, c.n), pg_temp.uid(6, c.n),
      jsonb_build_array(jsonb_build_object(
        'dog_id', pg_temp.uid(93, 1), 'class_id', pg_temp.uid(3, c.n),
        'handler_name', 'MYK9-2675 Exhibitor', 'client_fee_cents', c.client_cents)),
      pg_temp.uid(7, c.n), 'check');

    IF jsonb_array_length(result->'entries') <> 1 THEN
      RAISE EXCEPTION 'FAIL 3 case % (%) committed no entry: %', c.n, c.label, result;
    END IF;
    SELECT e.is_day_of_show, e.entry_fee INTO got_flag, got_fee
      FROM public.entries e WHERE e.id = (result->'entries'->0->>'entry_id')::uuid;

    IF got_flag IS DISTINCT FROM c.want_flag OR got_fee IS DISTINCT FROM c.want_fee THEN
      RAISE EXCEPTION 'FAIL 3 case % (%): flag/fee = %/% (expected %/%)',
        c.n, c.label, got_flag, got_fee, c.want_flag, c.want_fee;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 3 fee and day-of flag unchanged under D1 (b); an official still enters past the closing moment';
END;
$$;

-- The same show 23, as the exhibitor: past the closing moment, so refused (the official was not).
DO $$
DECLARE
  exhibitor_auth CONSTANT uuid := pg_temp.uid(92, 1);
  v_outcome text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', exhibitor_auth::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', exhibitor_auth, 'role', 'authenticated')::text, true);

  v_outcome := pg_temp.attempt(format(
    'SELECT public.submit_show_entries(%L, %L, %L::jsonb, %L, ''check'')',
    pg_temp.uid(1, 23), pg_temp.uid(6, 23),
    jsonb_build_array(jsonb_build_object(
      'dog_id', pg_temp.uid(93, 1), 'class_id', pg_temp.uid(4, 23),
      'handler_name', 'MYK9-2675 Exhibitor', 'client_fee_cents', 3000))::text,
    pg_temp.uid(7, 40)));
  IF v_outcome NOT LIKE '42501|entry period has closed%' THEN
    RAISE EXCEPTION 'FAIL 3 the exhibitor was not refused past the closing moment: %', v_outcome;
  END IF;
  RAISE NOTICE 'PASS 3 the exhibitor is refused where the official was not';
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Entry changes: jump height and class change at the closing minute and the minute after
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  exhibitor_auth CONSTANT uuid := pg_temp.uid(92, 1);
  c record;
  v_jump text;
  v_class text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', exhibitor_auth::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', exhibitor_auth, 'role', 'authenticated')::text, true);

  FOR c IN
    SELECT * FROM (VALUES
      (31, 'closing minute, class changes after close off',        'ok',     'ok'),
      (32, 'minute after the close, class changes after close off', 'closed', 'class_changes_not_allowed'),
      (33, 'minute after the close, class changes after close on',  'closed', 'ok'),
      (34, 'whole-day show, closes today, setting off',             'ok',     'ok'),
      (35, 'whole-day show, closed yesterday, setting off',         'closed', 'class_changes_not_allowed')
    ) AS v(n, label, want_jump, want_class)
    ORDER BY n
  LOOP
    v_jump := pg_temp.attempt(format(
      'SELECT public.update_own_entry_jump_height(%L, ''12"'', NULL)', pg_temp.uid(8, c.n)));
    v_jump := CASE
      WHEN v_jump LIKE 'ok|%' THEN 'ok'
      WHEN v_jump LIKE '42501|Entries have closed for this show%' THEN 'closed'
      ELSE v_jump
    END;
    IF v_jump IS DISTINCT FROM c.want_jump THEN
      RAISE EXCEPTION 'FAIL 4 case % (%) jump height: expected %, got %', c.n, c.label, c.want_jump, v_jump;
    END IF;
    -- The write itself: persisted on success, untouched on refusal.
    IF (SELECT e.jump_height FROM public.entries e WHERE e.id = pg_temp.uid(8, c.n))
       IS DISTINCT FROM (CASE WHEN v_jump = 'ok' THEN '12"' ELSE '8"' END) THEN
      RAISE EXCEPTION 'FAIL 4 case % (%) jump height: stored value does not match the outcome %', c.n, c.label, v_jump;
    END IF;

    v_class := pg_temp.attempt(format(
      'SELECT public.request_own_entry_class_change(%L, %L, ''wrong_level'')',
      pg_temp.uid(9, c.n), pg_temp.uid(4, c.n)));
    v_class := CASE
      WHEN v_class LIKE 'ok|%' THEN 'ok'
      WHEN v_class LIKE '22023|%|class_changes_not_allowed' THEN 'class_changes_not_allowed'
      ELSE v_class
    END;
    IF v_class IS DISTINCT FROM c.want_class THEN
      RAISE EXCEPTION 'FAIL 4 case % (%) class change: expected %, got %', c.n, c.label, c.want_class, v_class;
    END IF;
    -- The request is recorded on success, and the entry is left alone on refusal.
    IF (SELECT e.entry_status FROM public.entries e WHERE e.id = pg_temp.uid(9, c.n))
       IS DISTINCT FROM (CASE WHEN v_class = 'ok' THEN 'move-up-requested' ELSE 'confirmed' END) THEN
      RAISE EXCEPTION 'FAIL 4 case % (%) class change: entry status does not match the outcome %', c.n, c.label, v_class;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 4 entry changes follow the closing moment; the club setting still gates a class change after it';
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. The publish gate on the proposed row
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  admin_auth CONSTANT uuid := pg_temp.uid(92, 3);
  c_order     CONSTANT text := 'The entry window can''t close before it opens. Fix the entry dates, then publish.';
  c_published CONSTANT text := 'A published show has to keep its entry window: both dates set, and the close on or after the open. Discard this change or fix the dates.';
  v_state text;
  v_message text;
  v_status text;
  v_times text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin_auth::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', admin_auth, 'role', 'authenticated')::text, true);

  -- 5a. The list: the reversed same-day draft is blocked on its dates; the valid one is not.
  IF NOT (public.show_publish_blockers(pg_temp.uid(1, 42)) @> '[{"key": "entry_dates_out_of_order"}]'::jsonb) THEN
    RAISE EXCEPTION 'FAIL 5a a same-day window closing before it opens is not listed: %',
      public.show_publish_blockers(pg_temp.uid(1, 42));
  END IF;
  IF public.show_publish_blockers(pg_temp.uid(1, 41)) @> '[{"key": "entry_dates_out_of_order"}]'::jsonb THEN
    RAISE EXCEPTION 'FAIL 5a a same-day window opening before it closes is listed as out of order: %',
      public.show_publish_blockers(pg_temp.uid(1, 41));
  END IF;

  -- 5b. Publishing: the valid same-day window goes through, the reversed one is refused MK005.
  UPDATE public.shows SET status = 'published' WHERE id = pg_temp.uid(1, 41);
  SELECT status INTO v_status FROM public.shows WHERE id = pg_temp.uid(1, 41);
  IF v_status IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'FAIL 5b a same-day window with the open before the close did not publish: %', v_status;
  END IF;

  v_state := NULL;
  BEGIN
    UPDATE public.shows SET status = 'published' WHERE id = pg_temp.uid(1, 42);
    RAISE EXCEPTION 'FAIL 5b the reversed same-day window published';
  EXCEPTION WHEN SQLSTATE 'MK005' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    v_state := 'MK005';
  END;
  IF v_message IS DISTINCT FROM c_order THEN
    RAISE EXCEPTION 'FAIL 5b wrong text for the reversed window: %', v_message;
  END IF;

  -- 5c. A draft may hold a reversed window while it is being built.
  UPDATE public.shows SET entry_close_time = TIME '10:00' WHERE id = pg_temp.uid(1, 44);

  -- 5d. An already-published show: a change ONLY to entry_close_time that closes before the
  --     opening is refused, though the stored window is valid. Only the proposed row (NEW)
  --     shows the error. A later close, an unrelated edit and a repaired window all pass.
  v_message := NULL;
  BEGIN
    UPDATE public.shows SET entry_close_time = TIME '08:00' WHERE id = pg_temp.uid(1, 43);
    RAISE EXCEPTION 'FAIL 5d a time-only edit closing a published show before its opening saved';
  EXCEPTION WHEN SQLSTATE 'MK005' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
  END;
  IF v_message IS DISTINCT FROM c_published THEN
    RAISE EXCEPTION 'FAIL 5d wrong text for the published time-only edit: %', v_message;
  END IF;
  UPDATE public.shows SET entry_close_time = TIME '18:00' WHERE id = pg_temp.uid(1, 43);
  UPDATE public.shows SET name = 'MYK9-2675 Renamed' WHERE id = pg_temp.uid(1, 43);
  v_message := NULL;
  BEGIN
    UPDATE public.shows SET entry_open_time = TIME '19:00' WHERE id = pg_temp.uid(1, 43);
    RAISE EXCEPTION 'FAIL 5d moving the opening past the closing of a published show saved';
  EXCEPTION WHEN SQLSTATE 'MK005' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
  END;
  IF v_message IS DISTINCT FROM c_published THEN
    RAISE EXCEPTION 'FAIL 5d wrong text moving the opening: %', v_message;
  END IF;

  -- 5e. BEFORE INSERT: no stored row exists, so only the proposed one can be refused. The Add Show
  --     RPC takes the two times; a reversed same-day window is refused, a valid one is stored.
  v_message := NULL;
  BEGIN
    PERFORM public.create_show_with_children(
      jsonb_build_object(
        'id', pg_temp.uid(1, 45), 'name', 'MYK9-2675 Insert Reversed', 'organization', 'UKC',
        'start_date', (current_date + 10)::text, 'end_date', (current_date + 10)::text,
        'club_id', pg_temp.uid(90, 1), 'status', 'published', 'publishes_own_premium', true,
        'entry_open_date', (current_date + 5)::text, 'entry_close_date', (current_date + 5)::text,
        'entry_open_time', '17:00', 'entry_close_time', '09:00',
        'accept_check_payments', true, 'accept_cash_payments', true),
      '[]'::jsonb, '[]'::jsonb, NULL);
    RAISE EXCEPTION 'FAIL 5e a reversed same-day window was inserted as published';
  EXCEPTION WHEN SQLSTATE 'MK005' THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
  END;
  IF v_message IS DISTINCT FROM c_order THEN
    RAISE EXCEPTION 'FAIL 5e wrong text on the INSERT arm: %', v_message;
  END IF;

  PERFORM public.create_show_with_children(
    jsonb_build_object(
      'id', pg_temp.uid(1, 46), 'name', 'MYK9-2675 Insert Valid', 'organization', 'UKC',
      'start_date', (current_date + 10)::text, 'end_date', (current_date + 10)::text,
      'club_id', pg_temp.uid(90, 1), 'status', 'published', 'publishes_own_premium', true,
      'entry_open_date', (current_date + 5)::text, 'entry_close_date', (current_date + 5)::text,
      'entry_open_time', '09:15', 'entry_close_time', '17:00',
      'accept_check_payments', true, 'accept_cash_payments', true),
    '[]'::jsonb, '[]'::jsonb, NULL);
  SELECT entry_open_time::text || '/' || entry_close_time::text INTO v_times
    FROM public.shows WHERE id = pg_temp.uid(1, 46);
  IF v_times IS DISTINCT FROM '09:15:00/17:00:00' THEN
    RAISE EXCEPTION 'FAIL 5e create_show_with_children stored the times as %', v_times;
  END IF;

  -- Absent times (every client before the writer ships) take the whole-day defaults.
  PERFORM public.create_show_with_children(
    jsonb_build_object(
      'id', pg_temp.uid(1, 47), 'name', 'MYK9-2675 Insert No Times', 'organization', 'UKC',
      'start_date', (current_date + 10)::text, 'end_date', (current_date + 10)::text,
      'club_id', pg_temp.uid(90, 1), 'status', 'draft',
      'entry_open_date', (current_date + 5)::text, 'entry_close_date', (current_date + 6)::text,
      'accept_check_payments', true, 'accept_cash_payments', true),
    '[]'::jsonb, '[]'::jsonb, NULL);
  SELECT entry_open_time::text || '/' || entry_close_time::text INTO v_times
    FROM public.shows WHERE id = pg_temp.uid(1, 47);
  IF v_times IS DISTINCT FROM '00:00:00/23:59:00' THEN
    RAISE EXCEPTION 'FAIL 5e a create with no times stored %', v_times;
  END IF;

  RAISE NOTICE 'PASS 5 the publish gate judges the proposed row: list, publish, time-only edit, BEFORE INSERT';
END;
$$;

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);

ROLLBACK;
