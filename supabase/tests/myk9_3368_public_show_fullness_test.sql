-- MYK9-3368: the public full / wait-list read.
-- Behavioural contract for 20261223004300_myk9_3368_public_show_fullness.sql.
--
-- One show, one trial: class 3 (limit 1, wait list), class 4 (limit 1, none), class 5 (no limit).
-- Dog 9 holds the seat in classes 3 and 4.
--
--   1. anon may call it; the answer is booleans only.
--   2. Full classes read full; only the one with a wait list reads waitlist_open.
--   3. A wait list past its closing time is not offered.
--   4. The show's total reached marks every class and show_full.
--   5. A draft show, and a cancelled class, return no rows.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

CREATE FUNCTION pg_temp.uid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-00003368' || lpad(kind::text, 2, '0') || lpad(n::text, 2, '0'))::uuid
$$;

-- 'class:full:waitlist_open:show_full' in class order; '-' for no rows.
CREATE FUNCTION pg_temp.states() RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(
    format('%s:%s:%s:%s', right(f.class_id::text, 4)::int / 100, f."full", f.waitlist_open, f.show_full),
    ' ' ORDER BY f.class_id), '-')
  FROM public.get_public_show_fullness(pg_temp.uid(1, 1)) f
$$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.uid(90, 1), 'MYK9-3368 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.uid(90, 1);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.uid(91, 2), 'MYK9-3368', 'Other', 'myk9-3368-other@example.test');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, max_total_entries)
SELECT pg_temp.uid(1, 1), 'MYK9-3368 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.uid(90, 1), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, false, 125, NULL
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.uid(2, 1), pg_temp.uid(1, 1), 'MYK9-3368 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.uid(3, 1), pg_temp.uid(2, 1), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.uid(4, 1), pg_temp.uid(2, 1), 'Interior Advanced A', 'Interior', 'Advanced', 'upcoming', 'manual', 30, 1, false),
  (pg_temp.uid(5, 1), pg_temp.uid(2, 1), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, NULL, false);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.uid(93, 9), 'MYK9-3368 Dog 9', 'Nueve', 'Beagle', 'active', pg_temp.uid(91, 2));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.uid(93, 9), 'UKC', 'UKC33680009', true);

INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
SELECT pg_temp.uid(8, c), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(c, 1),
       pg_temp.uid(93, 9), pg_temp.uid(91, 2), 'confirmed', 'pending', 30
FROM unnest(ARRAY[3, 4]) AS c;

DO $$
BEGIN
  IF NOT has_function_privilege('anon', 'public.get_public_show_fullness(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 1 anon cannot call the read';
  END IF;
  IF pg_get_function_result('public.get_public_show_fullness(uuid)'::regprocedure)
     IS DISTINCT FROM 'TABLE(class_id uuid, "full" boolean, waitlist_open boolean, show_full boolean)' THEN
    RAISE EXCEPTION 'FAIL 1 the result is wider than booleans: %',
      pg_get_function_result('public.get_public_show_fullness(uuid)'::regprocedure);
  END IF;
  RAISE NOTICE 'PASS 1 anon may call it and gets booleans only';
END;
$$;

SET LOCAL ROLE anon;
SELECT set_config('myk9.test_states', pg_temp.states(), true);
RESET ROLE;

DO $$
BEGIN
  IF current_setting('myk9.test_states') IS DISTINCT FROM '3:t:t:f 4:t:f:f 5:f:f:f' THEN
    RAISE EXCEPTION 'FAIL 2 full classes as anon: %', current_setting('myk9.test_states');
  END IF;
  RAISE NOTICE 'PASS 2 full classes read full; only the wait-listed one reads waitlist_open';

  UPDATE public.shows
     SET waitlist_close_date = ((now() AT TIME ZONE 'UTC')::date - 1)::timestamp AT TIME ZONE 'UTC'
   WHERE id = pg_temp.uid(1, 1);
  IF pg_temp.states() IS DISTINCT FROM '3:t:f:f 4:t:f:f 5:f:f:f' THEN
    RAISE EXCEPTION 'FAIL 3 a closed wait list: %', pg_temp.states();
  END IF;
  RAISE NOTICE 'PASS 3 a closed wait list is not offered';

  UPDATE public.shows SET waitlist_close_date = NULL, max_total_entries = 2
   WHERE id = pg_temp.uid(1, 1);
  IF pg_temp.states() IS DISTINCT FROM '3:t:t:t 4:t:f:t 5:t:f:t' THEN
    RAISE EXCEPTION 'FAIL 4 the show total: %', pg_temp.states();
  END IF;
  RAISE NOTICE 'PASS 4 the show total marks every class';

  UPDATE public.classes SET status = 'cancelled' WHERE id = pg_temp.uid(5, 1);
  IF pg_temp.states() IS DISTINCT FROM '3:t:t:t 4:t:f:t' THEN
    RAISE EXCEPTION 'FAIL 5 a cancelled class: %', pg_temp.states();
  END IF;
  UPDATE public.shows SET status = 'draft' WHERE id = pg_temp.uid(1, 1);
  IF pg_temp.states() IS DISTINCT FROM '-' THEN
    RAISE EXCEPTION 'FAIL 5 a draft show: %', pg_temp.states();
  END IF;
  RAISE NOTICE 'PASS 5 a cancelled class and a draft show say nothing';
END;
$$;

ROLLBACK;
