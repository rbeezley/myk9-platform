-- Behavioral test for 20261222224700_myk9_3282_move_show_trial_days.sql (MYK9-3282).
--
-- Cases: 0 grants; 1 a signed-in person who does not manage the show is refused; 2 a preview
-- writes nothing; 3 apply moves every live trial by the same days, keeps gaps and a
-- soft-deleted trial, leaves the entry window, and the show dates follow; 4 a stale fingerprint
-- is refused; 5 shifting the window crosses the March daylight-saving change without moving a
-- day; 6 moving earlier with entries closing after the new first day is blocked and writes
-- nothing; 7 a day-of show is blocked unless the window moves with it; 8 a started trial, the
-- same day and a past day are blocked.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/myk9_3282_move_show_trial_days_test.sql
-- All fixtures roll back.

BEGIN;

CREATE FUNCTION pg_temp.uid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-00003282' || lpad(kind::text, 2, '0') || lpad(n::text, 2, '0'))::uuid
$$;

CREATE FUNCTION pg_temp.check_eq(p_label text, p_actual text, p_expected text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL % : expected %, got %', p_label, p_expected, p_actual;
  END IF;
END;
$$;

-- Blocker codes of a result, comma-joined; '' when the move is allowed.
CREATE FUNCTION pg_temp.blockers(p jsonb) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(b ->> 'code', ',' ORDER BY b ->> 'code'), '')
    FROM jsonb_array_elements(p -> 'blockers') b
$$;

CREATE FUNCTION pg_temp.days(p_n int) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(t.date::text, ',' ORDER BY t.name)
    FROM public.trials t WHERE t.show_id = pg_temp.uid(1, p_n)
$$;

CREATE FUNCTION pg_temp.win(p_n int) RETURNS text LANGUAGE sql AS $$
  SELECT format('%s..%s/%s..%s',
    (s.entry_open_date AT TIME ZONE 'UTC')::date, (s.entry_close_date AT TIME ZONE 'UTC')::date,
    (s.start_date AT TIME ZONE 'UTC')::date, (s.end_date AT TIME ZONE 'UTC')::date)
    FROM public.shows s WHERE s.id = pg_temp.uid(1, p_n)
$$;

-- Preview, or apply with the preview's own fingerprint.
CREATE FUNCTION pg_temp.mv(p_n int, p_day date, p_shift boolean, p_apply boolean)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
  v := public.move_show_trial_days(pg_temp.uid(1, p_n), p_day, p_shift, false, NULL);
  IF p_apply THEN
    v := public.move_show_trial_days(pg_temp.uid(1, p_n), p_day, p_shift, true, v ->> 'fingerprint');
  END IF;
  RETURN v;
END;
$$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.uid(90, 1), 'MYK9-3282 Club', now());

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.uid(91, 1), 'MYK9-3282', 'Admin', 'myk9-3282-admin@example.test'),
       (pg_temp.uid(91, 2), 'MYK9-3282', 'Stranger', 'myk9-3282-stranger@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.uid(92, n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       e, '', now(), now(), now(), '{}', '{}', false, false, false
  FROM (VALUES (1, 'myk9-3282-admin@example.test'), (2, 'myk9-3282-stranger@example.test')) v(n, e);
UPDATE public.people SET auth_user_id = pg_temp.uid(92, 1) WHERE id = pg_temp.uid(91, 1);
UPDATE public.people SET auth_user_id = pg_temp.uid(92, 2) WHERE id = pg_temp.uid(91, 2);
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.uid(91, 1), r.id, pg_temp.uid(90, 1), true, pg_temp.uid(92, 1)
  FROM public.roles r WHERE r.name = 'club_admin';

-- A draft show: trials 2027-03-03 and twice 2027-03-04, entries 2027-01-04 to p_close.
CREATE FUNCTION pg_temp.mk_show(p_n int, p_close date, p_day_of boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                            entry_open_date, entry_close_date, entry_close_time)
  VALUES (pg_temp.uid(1, p_n), 'MYK9-3282 Show ' || p_n, 'AKC',
          DATE '2027-03-03'::timestamp AT TIME ZONE 'UTC', DATE '2027-03-04'::timestamp AT TIME ZONE 'UTC',
          pg_temp.uid(90, 1), 'draft',
          DATE '2027-01-04'::timestamp AT TIME ZONE 'UTC', p_close::timestamp AT TIME ZONE 'UTC', TIME '23:59');
  INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
  SELECT pg_temp.uid(10 + p_n, k), pg_temp.uid(1, p_n), 'T' || k, d, 'AKC', 'Scent Work', 'America/Chicago'
    FROM (VALUES (1, DATE '2027-03-03'), (2, DATE '2027-03-04'), (3, DATE '2027-03-04')) v(k, d);
  IF p_day_of THEN
    UPDATE public.shows SET accepts_day_of_entries = true WHERE id = pg_temp.uid(1, p_n);
  END IF;
END;
$$;

-- 0. Grants
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.move_show_trial_days(uuid, date, boolean, boolean, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 0 anon can call move_show_trial_days';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.move_show_trial_days(uuid, date, boolean, boolean, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 0 authenticated cannot call move_show_trial_days';
  END IF;
END $$;

SELECT pg_temp.mk_show(1, DATE '2027-02-20');
SELECT pg_temp.mk_show(2, DATE '2027-03-01');
SELECT pg_temp.mk_show(3, DATE '2027-03-03', true);

-- 1. Not a manager of the show.
SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 2)::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.uid(92, 2), 'role', 'authenticated')::text, true);
DO $$
BEGIN
  PERFORM public.move_show_trial_days(pg_temp.uid(1, 1), DATE '2027-03-10', false, false, NULL);
  RAISE EXCEPTION 'FAIL 1 a stranger previewed the move';
EXCEPTION WHEN insufficient_privilege THEN
  NULL;
END $$;

SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 1)::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.uid(92, 1), 'role', 'authenticated')::text, true);

-- 2. Preview writes nothing.
SELECT pg_temp.check_eq('2 allowed', pg_temp.blockers(pg_temp.mv(1, DATE '2027-03-10', false, false)), '');
SELECT pg_temp.check_eq('2 nothing moved', pg_temp.days(1), '2027-03-03,2027-03-04,2027-03-04');

-- 4. A fingerprint from another state is refused.
DO $$
BEGIN
  PERFORM public.move_show_trial_days(pg_temp.uid(1, 1), DATE '2027-03-10', false, true, 'old');
  RAISE EXCEPTION 'FAIL 4 a stale preview was applied';
EXCEPTION WHEN serialization_failure THEN
  NULL;
END $$;
SELECT pg_temp.check_eq('4 nothing moved', pg_temp.days(1), '2027-03-03,2027-03-04,2027-03-04');

-- 3. Apply without the window; a soft-deleted trial stays where it was.
UPDATE public.trials SET deleted_at = now() WHERE id = pg_temp.uid(11, 3);
SELECT pg_temp.check_eq('3 applied', pg_temp.mv(1, DATE '2027-03-10', false, true) ->> 'applied', 'true');
SELECT pg_temp.check_eq('3 days', pg_temp.days(1), '2027-03-10,2027-03-11,2027-03-04');
SELECT pg_temp.check_eq('3 window kept, show follows', pg_temp.win(1), '2027-01-04..2027-02-20/2027-03-10..2027-03-11');

-- 5. Shift the window too, across the 2027-03-14 daylight-saving change.
SELECT pg_temp.check_eq('5 applied', pg_temp.mv(1, DATE '2027-03-31', true, true) ->> 'applied', 'true');
SELECT pg_temp.check_eq('5 all moved 21 days', pg_temp.win(1), '2027-01-25..2027-03-13/2027-03-31..2027-04-01');

-- 6. Show 2 closes 03-01; a first day of 02-24 without the window is blocked.
SELECT pg_temp.check_eq('6 blocked', pg_temp.blockers(pg_temp.mv(2, DATE '2027-02-24', false, true)), 'closes_after_start');
SELECT pg_temp.check_eq('6 nothing moved', pg_temp.days(2), '2027-03-03,2027-03-04,2027-03-04');
SELECT pg_temp.check_eq('6 with the window', pg_temp.mv(2, DATE '2027-02-24', true, true) ->> 'applied', 'true');
SELECT pg_temp.check_eq('6 moved', pg_temp.win(2), '2026-12-28..2027-02-22/2027-02-24..2027-02-25');

-- 7. Day-of show: close must stay on the first trial day.
SELECT pg_temp.check_eq('7 blocked', pg_temp.blockers(pg_temp.mv(3, DATE '2027-03-10', false, true)), 'day_of_close');
SELECT pg_temp.check_eq('7 with the window', pg_temp.mv(3, DATE '2027-03-10', true, true) ->> 'applied', 'true');
SELECT pg_temp.check_eq('7 moved', pg_temp.win(3), '2027-01-11..2027-03-10/2027-03-10..2027-03-11');

-- 8. Same day, past day, started trial.
SELECT pg_temp.check_eq('8 same day', pg_temp.blockers(pg_temp.mv(2, DATE '2027-02-24', false, false)), 'same_day');
SELECT pg_temp.check_eq('8 past', pg_temp.blockers(pg_temp.mv(2, DATE '2020-01-01', true, false)), 'in_past');
UPDATE public.trials SET status = 'in_progress' WHERE id = pg_temp.uid(12, 1);
SELECT pg_temp.check_eq('8 started', pg_temp.blockers(pg_temp.mv(2, DATE '2027-04-07', true, true)), 'trial_started');
SELECT pg_temp.check_eq('8 nothing moved', pg_temp.days(2), '2027-02-24,2027-02-25,2027-02-25');

ROLLBACK;
