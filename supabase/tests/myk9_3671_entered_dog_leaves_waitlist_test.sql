-- MYK9-3671 (migration 20261227221700): a dog entered in a class leaves that class's waitlist.
--
-- One published show, one trial, three classes. Dog 401 waits in C1 and C2, dog 402 in C1,
-- dog 403 in C3. C3 has a free spot, so its row can be offered.
--
-- L1 an entry written for dog 401 in C1 (as a device's saved entry is when it is sent) removes
--    that waiting row
-- L2 dog 402's row in C1 and dog 401's row in C2 stay
-- L3 an entry created already withdrawn leaves the waiting row alone
-- L4 an offer still works: promoting dog 403 creates its entry and marks the row 'offered'
-- L5 wiring: the function is SECURITY DEFINER (a club admin's entry must clear the row too) and
--    not callable by clients
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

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
  SELECT ('00000000-0000-0000-0000-000003671' || p_suffix)::uuid
$f$;

-- The dog's waitlist row in a class, by status; 'none' when there is no row.
CREATE FUNCTION pg_temp.wait_status(p_dog text, p_class text)
RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT COALESCE((SELECT string_agg(w.status, ',') FROM public.waitlist_entries w
                    WHERE w.dog_id = pg_temp.id(p_dog) AND w.class_id = pg_temp.id(p_class)), 'none')
$f$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3671 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Owner3671', 'myk9-3671-owner@example.test');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT pg_temp.id('101'), 'MYK9-3671 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-3671 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 5, true),
  (pg_temp.id('302'), pg_temp.id('201'), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, 5, true),
  (pg_temp.id('303'), pg_temp.id('201'), 'Exterior Novice A', 'Exterior', 'Novice', 'upcoming', 'manual', 30, 5, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3671 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3671 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3671 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011'));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('401'), 'UKC', 'UKC36710001', true),
       (pg_temp.id('402'), 'UKC', 'UKC36710002', true),
       (pg_temp.id('403'), 'UKC', 'UKC36710003', true);

INSERT INTO public.waitlist_entries (id, class_id, dog_id, position, joined_via)
VALUES (pg_temp.id('601'), pg_temp.id('301'), pg_temp.id('401'), 1, 'mail_in'),
       (pg_temp.id('602'), pg_temp.id('301'), pg_temp.id('402'), 2, 'mail_in'),
       (pg_temp.id('603'), pg_temp.id('302'), pg_temp.id('401'), 1, 'mail_in'),
       (pg_temp.id('604'), pg_temp.id('303'), pg_temp.id('403'), 1, 'mail_in');

-- ---------------------------------------------------------------------------
-- L1-L2: the entry is created
-- ---------------------------------------------------------------------------
INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee, capacity_override)
VALUES (pg_temp.id('501'), pg_temp.id('101'), pg_temp.id('201'), pg_temp.id('301'),
        pg_temp.id('401'), pg_temp.id('011'), 'confirmed', 'pending', 30, true);

SELECT pg_temp.expect_eq(pg_temp.wait_status('401', '301'), 'none',
                         'L1 the entered dog is off that class''s waitlist');
SELECT pg_temp.expect_eq(pg_temp.wait_status('402', '301'), 'waiting',
                         'L2 another dog waiting for the class stays');
SELECT pg_temp.expect_eq(pg_temp.wait_status('401', '302'), 'waiting',
                         'L2 the same dog stays on another class''s waitlist');

-- ---------------------------------------------------------------------------
-- L3: an entry that was never live
-- ---------------------------------------------------------------------------
INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
VALUES (pg_temp.id('502'), pg_temp.id('101'), pg_temp.id('201'), pg_temp.id('302'),
        pg_temp.id('401'), pg_temp.id('011'), 'withdrawn', 'pending', 30);

SELECT pg_temp.expect_eq(pg_temp.wait_status('401', '302'), 'waiting',
                         'L3 a withdrawn entry does not end the wait');

-- ---------------------------------------------------------------------------
-- L4: an offer
-- ---------------------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT public.promote_waitlist_entry_internal(pg_temp.id('604'));
RESET ROLE;

SELECT pg_temp.expect_eq(
  (SELECT w.status || ' / ' || e.entry_status
     FROM public.waitlist_entries w JOIN public.entries e ON e.id = w.promoted_entry_id
    WHERE w.id = pg_temp.id('604')),
  'offered / pending-payment', 'L4 an offer keeps its row and creates its entry');

-- ---------------------------------------------------------------------------
-- L5: wiring
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_eq(
  (SELECT p.prosecdef::text || ' / '
          || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text || ' / '
          || has_function_privilege('anon', p.oid, 'EXECUTE')::text
     FROM pg_proc p WHERE p.oid = 'private.entries_leave_waitlist()'::regprocedure),
  'true / false / false', 'L5 runs as definer and no client can call it');

ROLLBACK;
