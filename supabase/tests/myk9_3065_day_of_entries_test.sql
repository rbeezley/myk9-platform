-- Behavioral test for 20261215041300_myk9_3065_day_of_entries.sql (MYK9-3065).
--
-- A show that takes day-of entries has to close on its first trial day, no earlier than one
-- hour before that trial starts. private.day_of_entry_close_problem answers NULL or the first
-- problem; trg_enforce_day_of_entry_close turns a problem into a 22023 refusal with the problem
-- as the hint.
--
-- Cases: 0 wiring (column, default, grants); 1 setting off never refuses; 2 close on the first
-- trial day at and after the one-hour line is fine, a minute before is refused; 3 close on
-- another day is refused; 4 12-hour start text and an unreadable start text; 5 a show with no
-- trial yet cannot be judged; 6 turning the setting on later re-checks the stored close; 7 an early-discount end date
-- (MYK9-3085) needs the setting on and is cleared when it goes off.
--
-- Run against a database where all migrations are applied:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/myk9_3065_day_of_entries_test.sql
-- All fixtures roll back.

BEGIN;

CREATE FUNCTION pg_temp.uid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-00003065' || lpad(kind::text, 2, '0') || lpad(n::text, 2, '0'))::uuid
$$;

-- Run one statement and say how it ended: 'ok', or 'SQLSTATE|hint'.
CREATE FUNCTION pg_temp.attempt(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v_state text;
  v_hint text;
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_hint = PG_EXCEPTION_HINT;
  RETURN v_state || '|' || coalesce(v_hint, '');
END;
$$;

CREATE FUNCTION pg_temp.check_eq(p_label text, p_actual text, p_expected text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL % : expected %, got %', p_label, p_expected, p_actual;
  END IF;
END;
$$;

-- 0. Wiring
DO $$
BEGIN
  IF (SELECT format_type(a.atttypid, a.atttypmod) || '/' || a.attnotnull::text || '/' || pg_get_expr(d.adbin, d.adrelid)
        FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = 'public.shows'::regclass AND a.attname = 'accepts_day_of_entries')
     IS DISTINCT FROM 'boolean/true/false' THEN
    RAISE EXCEPTION 'FAIL 0 accepts_day_of_entries is not boolean NOT NULL DEFAULT false';
  END IF;
  IF NOT has_column_privilege('anon', 'public.shows', 'accepts_day_of_entries', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.shows', 'accepts_day_of_entries', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL 0 the public page cannot read accepts_day_of_entries';
  END IF;
  IF has_function_privilege('anon', 'private.day_of_entry_close_problem(public.shows)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.day_of_entry_close_problem(public.shows)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 0 an API role can call private.day_of_entry_close_problem';
  END IF;
  IF has_function_privilege('authenticated', 'public.enforce_day_of_entry_close()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 0 an API role can call the trigger function';
  END IF;
END $$;

INSERT INTO public.clubs (id, name, authorized_at) VALUES (pg_temp.uid(90, 1), 'MYK9-3065 Club', now());

-- A show closing on p_close_day at p_close_time, one trial on 2027-03-06 starting p_start (text).
CREATE FUNCTION pg_temp.mk_show(p_n int, p_accepts boolean, p_close_day date, p_close_time time, p_start text, p_with_trial boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                            entry_open_date, entry_close_date, entry_close_time, accepts_day_of_entries)
  VALUES (pg_temp.uid(1, p_n), 'MYK9-3065 Show ' || p_n, 'AKC',
          DATE '2027-03-06'::timestamp AT TIME ZONE 'UTC', DATE '2027-03-06'::timestamp AT TIME ZONE 'UTC',
          pg_temp.uid(90, 1), 'draft',
          DATE '2027-01-01'::timestamp AT TIME ZONE 'UTC',
          p_close_day::timestamp AT TIME ZONE 'UTC', p_close_time, false);
  IF p_with_trial THEN
    INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone, planned_start_time)
    VALUES (pg_temp.uid(2, p_n), pg_temp.uid(1, p_n), 'T' || p_n, DATE '2027-03-06', 'AKC', 'Scent Work',
            'America/Chicago', p_start);
  END IF;
  IF p_accepts THEN
    UPDATE public.shows SET accepts_day_of_entries = true WHERE id = pg_temp.uid(1, p_n);
  END IF;
END;
$$;

-- 1. Off never refuses, whatever the close.
SELECT pg_temp.mk_show(1, false, DATE '2027-03-01', TIME '12:00', '9:00 AM');
SELECT pg_temp.check_eq('1 off, close days early',
  (SELECT private.day_of_entry_close_problem(s) FROM public.shows s WHERE s.id = pg_temp.uid(1, 1)), NULL);

-- 2. Event-day close: the one-hour line is 08:00 for a 9:00 AM start.
SELECT pg_temp.mk_show(2, true, DATE '2027-03-06', TIME '08:00', '9:00 AM');
SELECT pg_temp.check_eq('2 close exactly one hour before',
  (SELECT private.day_of_entry_close_problem(s) FROM public.shows s WHERE s.id = pg_temp.uid(1, 2)), NULL);
SELECT pg_temp.check_eq('2 a minute before the line is refused',
  pg_temp.attempt(format($f$UPDATE public.shows SET entry_close_time = TIME '07:59' WHERE id = %L$f$, pg_temp.uid(1, 2))),
  '22023|close_too_early');
SELECT pg_temp.check_eq('2 after the trial starts is fine',
  pg_temp.attempt(format($f$UPDATE public.shows SET entry_close_time = TIME '23:59' WHERE id = %L$f$, pg_temp.uid(1, 2))),
  'ok');

-- 3. Close on another day is refused, on insert of the setting and on a later date edit.
SELECT pg_temp.check_eq('3 close the day before',
  pg_temp.attempt(format($f$UPDATE public.shows SET entry_close_date = DATE '2027-03-05'::timestamp AT TIME ZONE 'UTC' WHERE id = %L$f$, pg_temp.uid(1, 2))),
  '22023|close_not_event_day');
SELECT pg_temp.check_eq('3 setting on with an early close',
  pg_temp.attempt($f$SELECT pg_temp.mk_show(3, true, DATE '2027-03-02', TIME '12:00', '9:00 AM')$f$),
  '22023|close_not_event_day');

-- 4. 24-hour and 12-hour start text read the same; unreadable text cannot be judged.
SELECT pg_temp.mk_show(4, true, DATE '2027-03-06', TIME '14:00', '14:30');
SELECT pg_temp.check_eq('4 24-hour start, noon close is before 13:30',
  pg_temp.attempt(format($f$UPDATE public.shows SET entry_close_time = TIME '12:00' WHERE id = %L$f$, pg_temp.uid(1, 4))),
  '22023|close_too_early');
SELECT pg_temp.check_eq('4 24-hour start, 13:30 close is fine',
  pg_temp.attempt(format($f$UPDATE public.shows SET entry_close_time = TIME '13:30' WHERE id = %L$f$, pg_temp.uid(1, 4))),
  'ok');
SELECT pg_temp.check_eq('4 2:30 PM reads as 14:30',
  pg_temp.attempt($f$SELECT pg_temp.mk_show(5, true, DATE '2027-03-06', TIME '13:29', '2:30 PM')$f$),
  '22023|close_too_early');
SELECT pg_temp.check_eq('4 start text with seconds reads the same',
  pg_temp.attempt($f$SELECT pg_temp.mk_show(9, true, DATE '2027-03-06', TIME '07:59', '09:00:00')$f$),
  '22023|close_too_early');
SELECT pg_temp.mk_show(6, true, DATE '2027-03-06', TIME '06:00', 'after lunch');
SELECT pg_temp.check_eq('4 unreadable start cannot be judged',
  (SELECT private.day_of_entry_close_problem(s) FROM public.shows s WHERE s.id = pg_temp.uid(1, 6)), NULL);

-- 5. No trial yet: only the setting and the dates exist, nothing to judge.
SELECT pg_temp.mk_show(7, true, DATE '2027-03-06', TIME '06:00', NULL, false);
SELECT pg_temp.check_eq('5 no trial',
  (SELECT private.day_of_entry_close_problem(s) FROM public.shows s WHERE s.id = pg_temp.uid(1, 7)), NULL);

-- 6. Turning the setting on re-checks the stored close.
SELECT pg_temp.mk_show(8, false, DATE '2027-03-02', TIME '12:00', '9:00 AM');
SELECT pg_temp.check_eq('6 turning on with a stored early close',
  pg_temp.attempt(format($f$UPDATE public.shows SET accepts_day_of_entries = true WHERE id = %L$f$, pg_temp.uid(1, 8))),
  '22023|close_not_event_day');

-- 7. MYK9-3085: an early-discount end date needs the setting on, and turning it off clears it.
SELECT pg_temp.check_eq('7 a date with the setting off',
  pg_temp.attempt(format($f$UPDATE public.shows SET early_discount_ends_on = DATE '2027-03-01' WHERE id = %L$f$, pg_temp.uid(1, 8))),
  '23514|');
SELECT pg_temp.check_eq('7 a date with the setting on',
  pg_temp.attempt(format($f$UPDATE public.shows SET early_discount_ends_on = DATE '2027-03-01' WHERE id = %L$f$, pg_temp.uid(1, 4))),
  'ok');
SELECT pg_temp.check_eq('7 turning off and keeping the date',
  pg_temp.attempt(format($f$UPDATE public.shows SET accepts_day_of_entries = false WHERE id = %L$f$, pg_temp.uid(1, 4))),
  '23514|');
SELECT pg_temp.check_eq('7 turning off and clearing the date',
  pg_temp.attempt(format($f$UPDATE public.shows SET accepts_day_of_entries = false, early_discount_ends_on = NULL WHERE id = %L$f$, pg_temp.uid(1, 4))),
  'ok');

ROLLBACK;
