-- MYK9-2685 + MYK9-2692: one wait-list path for exhibitors.
-- Behavioural contract for 20261202141700_myk9_2685_one_waitlist_path.sql.
--
-- One published show, one trial, classes with an entry limit of one and wait lists on:
--   03 Interior Novice A     full (another exhibitor's dog)
--   04 Interior Advanced A   full (another exhibitor's dog)
--   05 Container Novice A    open
--   06 Container Advanced A  full, takes no wait list
--   07 Exterior Novice A     full, used for the class-status refusals
--   08 Exterior Advanced A   full (the other exhibitor's dog 8)
-- The exhibitor joins as the cart's checkout does, one add_to_waitlist call per line.
--
--   1. A full class: joined, one waiting row, no entry, no entry form created.
--   2. The same request again returns the same row (a retry is a no-op).
--   3. An open class: refused with HINT 'waitlist_spot_opened' naming it; nothing written.
--   4. A co-owned dog already waiting under the other owner: that row is never returned; refused.
--   5. A withdrawn dog, a deleted dog, a deleted class and a draft show: refused.
--   6. A full class that takes no wait list: refused.
--   7. Cancelled, started (a dog in the ring) and finished classes: refused.
--   8. Entry window closed, not yet open, and online entries off: refused.
--   9. Wiring: add_to_waitlist is SECURITY DEFINER and not anon-executable; join_waitlists is gone.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

BEGIN;

-- Ids: 00002685 + kind (2 digits) + n (2 digits).
CREATE FUNCTION pg_temp.uid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-00002685' || lpad(kind::text, 2, '0') || lpad(n::text, 2, '0'))::uuid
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

-- The exhibitor's profile id (handle_new_user creates it).
CREATE FUNCTION pg_temp.profile() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.uid(92, 1)
$$;

CREATE FUNCTION pg_temp.other_profile() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.uid(92, 2)
$$;

-- add_to_waitlist for one of the exhibitor's dogs; returns the row id.
CREATE FUNCTION pg_temp.join(p_dog int, p_class int) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.attempt(format(
    'SELECT (public.add_to_waitlist(%L, %L, %L)).id',
    pg_temp.uid(p_class, 1), pg_temp.profile(), pg_temp.uid(93, p_dog)))
$$;

-- What one of the exhibitor's dogs holds on the show, as one comparable line.
CREATE FUNCTION pg_temp.dog_state(p_dog int) RETURNS text LANGUAGE sql AS $$
  SELECT format('entries=%s waiting=%s forms=%s',
    (SELECT count(*) FROM public.entries e
      WHERE e.dog_id = pg_temp.uid(93, p_dog) AND e.deleted_at IS NULL),
    (SELECT COALESCE(string_agg(c.name, ',' ORDER BY c.name), 'none')
       FROM public.waitlist_entries w JOIN public.classes c ON c.id = w.class_id
      WHERE w.dog_id = pg_temp.uid(93, p_dog) AND w.status = 'waiting'),
    (SELECT count(*) FROM public.enrollments en WHERE en.show_id = pg_temp.uid(1, 1)))
$$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.uid(90, 1), 'MYK9-2685 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.uid(90, 1);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  (pg_temp.uid(91, 1), 'MYK9-2685', 'Exhibitor', 'myk9-2685-exhibitor@example.test'),
  (pg_temp.uid(91, 2), 'MYK9-2685', 'Other', 'myk9-2685-other@example.test');

-- People first, so handle_new_user adopts the row by email and creates the exhibitor profile.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.uid(92, 1), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-2685-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.uid(92, 1) WHERE id = pg_temp.uid(91, 1);

-- The other exhibitor, who holds dog 9's wait-list row in case 4.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.uid(92, 2), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-2685-other@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.uid(92, 2) WHERE id = pg_temp.uid(91, 2);

DO $$
BEGIN
  IF pg_temp.profile() IS NULL OR pg_temp.other_profile() IS NULL THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not create the exhibitor profiles';
  END IF;
END;
$$;

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT pg_temp.uid(1, 1), 'MYK9-2685 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.uid(90, 1), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.uid(2, 1), pg_temp.uid(1, 1), 'MYK9-2685 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

-- status_source = 'manual' so the auto-derivation trigger leaves the status alone.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.uid(3, 1), pg_temp.uid(2, 1), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, NULL),
  (pg_temp.uid(4, 1), pg_temp.uid(2, 1), 'Interior Advanced A', 'Interior', 'Advanced', 'upcoming', 'manual', 30, 1, NULL),
  (pg_temp.uid(5, 1), pg_temp.uid(2, 1), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, 1, NULL),
  (pg_temp.uid(6, 1), pg_temp.uid(2, 1), 'Container Advanced A', 'Container', 'Advanced', 'upcoming', 'manual', 30, 1, false),
  (pg_temp.uid(7, 1), pg_temp.uid(2, 1), 'Exterior Novice A', 'Exterior', 'Novice', 'upcoming', 'manual', 30, 1, NULL),
  (pg_temp.uid(8, 1), pg_temp.uid(2, 1), 'Exterior Advanced A', 'Exterior', 'Advanced', 'upcoming', 'manual', 30, 1, NULL);

-- Dogs 1 and 2 are the exhibitor's; dogs 8 and 9 are the other exhibitor's. Dog 9 fills 03, 04,
-- 06 and 07; dog 8 fills 08.
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.uid(93, 1), 'MYK9-2685 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.uid(91, 1)),
       (pg_temp.uid(93, 2), 'MYK9-2685 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.uid(91, 1)),
       (pg_temp.uid(93, 8), 'MYK9-2685 Dog 8', 'Ocho', 'Beagle', 'active', pg_temp.uid(91, 2)),
       (pg_temp.uid(93, 9), 'MYK9-2685 Dog 9', 'Nueve', 'Beagle', 'active', pg_temp.uid(91, 2));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.uid(93, 1), 'UKC', 'UKC26850001', true),
       (pg_temp.uid(93, 2), 'UKC', 'UKC26850002', true),
       (pg_temp.uid(93, 8), 'UKC', 'UKC26850008', true),
       (pg_temp.uid(93, 9), 'UKC', 'UKC26850009', true);

INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
SELECT pg_temp.uid(8, c), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(c, 1),
       pg_temp.uid(93, 9), pg_temp.uid(91, 2), 'confirmed', 'pending', 30
FROM unnest(ARRAY[3, 4, 6, 7]) AS c
UNION ALL
SELECT pg_temp.uid(8, 8), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(8, 1),
       pg_temp.uid(93, 8), pg_temp.uid(91, 2), 'confirmed', 'pending', 30;

SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 1)::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.uid(92, 1), 'role', 'authenticated')::text, true);

-- ---------------------------------------------------------------------------
-- 1 + 2. A full class: joined, no entry, no form; a retry returns the same row
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_first text := pg_temp.join(1, 3);
  v_again text;
BEGIN
  IF v_first NOT LIKE 'ok|%' THEN
    RAISE EXCEPTION 'FAIL 1 joining a full class was refused: %', v_first;
  END IF;
  IF pg_temp.dog_state(1) IS DISTINCT FROM 'entries=0 waiting=Interior Novice A forms=0' THEN
    RAISE EXCEPTION 'FAIL 1 unexpected state after joining: %', pg_temp.dog_state(1);
  END IF;
  RAISE NOTICE 'PASS 1 a full class is joined with no entry and no entry form';

  v_again := pg_temp.join(1, 3);
  IF v_again IS DISTINCT FROM v_first THEN
    RAISE EXCEPTION 'FAIL 2 a retry returned %, expected %', v_again, v_first;
  END IF;
  RAISE NOTICE 'PASS 2 a retry returns the same row';
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. An open class: refused, nothing written
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_out text := pg_temp.join(1, 5);
BEGIN
  IF v_out IS DISTINCT FROM
       'P0001|Good news: a spot opened in Container Novice A (MYK9-2685 Trial), so it is no longer a waitlist request. Nothing was entered. Check the price and choose how to pay, or remove the class.|waitlist_spot_opened' THEN
    RAISE EXCEPTION 'FAIL 3 expected the spot-opened refusal, got %', v_out;
  END IF;
  IF pg_temp.dog_state(1) IS DISTINCT FROM 'entries=0 waiting=Interior Novice A forms=0' THEN
    RAISE EXCEPTION 'FAIL 3 the refusal wrote something: %', pg_temp.dog_state(1);
  END IF;
  RAISE NOTICE 'PASS 3 an open class refuses the wait list and writes nothing';
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. A co-owned dog waiting under the other owner: that row is not returned
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_other_row uuid;
  v_out text;
BEGIN
  -- Dog 9 is co-owned by the exhibitor; the other owner already waits with it in 08.
  UPDATE public.dogs SET co_owner_id = pg_temp.uid(91, 1) WHERE id = pg_temp.uid(93, 9);
  INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
  VALUES (pg_temp.uid(8, 1), pg_temp.other_profile(), pg_temp.uid(93, 9), 1, 'online')
  RETURNING id INTO v_other_row;

  v_out := pg_temp.join(9, 8);
  IF v_out = 'ok|' || v_other_row THEN
    RAISE EXCEPTION 'FAIL 4 the other exhibitor''s row was returned to the caller';
  END IF;
  IF v_out IS DISTINCT FROM
       '42501|This class already has this dog on its waitlist under another exhibitor. Contact the show secretary: Exterior Advanced A (MYK9-2685 Trial)|' THEN
    RAISE EXCEPTION 'FAIL 4 expected the other-exhibitor refusal, got %', v_out;
  END IF;
  RAISE NOTICE 'PASS 4 a co-owner''s retry never returns the other exhibitor''s row';
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. A withdrawn dog, and rows the select policies hide
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_out text;
BEGIN
  INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                              payment_status, entry_fee)
  VALUES (pg_temp.uid(9, 1), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(4, 1),
          pg_temp.uid(93, 2), pg_temp.uid(91, 1), 'withdrawn', 'paid', 30);
  v_out := pg_temp.join(2, 4);
  IF v_out IS DISTINCT FROM
       '42501|This class cannot be entered online again after the dog was withdrawn or pulled from it. Contact the show secretary: Interior Advanced A (MYK9-2685 Trial)|' THEN
    RAISE EXCEPTION 'FAIL 5 withdrawn: got %', v_out;
  END IF;
  DELETE FROM public.entries WHERE id = pg_temp.uid(9, 1);

  UPDATE public.dogs SET deleted_at = now() WHERE id = pg_temp.uid(93, 2);
  v_out := pg_temp.join(2, 4);
  IF v_out IS DISTINCT FROM format('P0002|dog %s not found|', pg_temp.uid(93, 2)) THEN
    RAISE EXCEPTION 'FAIL 5 deleted dog: got %', v_out;
  END IF;
  UPDATE public.dogs SET deleted_at = NULL WHERE id = pg_temp.uid(93, 2);

  UPDATE public.classes SET deleted_at = now() WHERE id = pg_temp.uid(4, 1);
  v_out := pg_temp.join(2, 4);
  IF v_out IS DISTINCT FROM format('P0002|class %s not found|', pg_temp.uid(4, 1)) THEN
    RAISE EXCEPTION 'FAIL 5 deleted class: got %', v_out;
  END IF;
  UPDATE public.classes SET deleted_at = NULL WHERE id = pg_temp.uid(4, 1);

  UPDATE public.shows SET status = 'draft' WHERE id = pg_temp.uid(1, 1);
  v_out := pg_temp.join(2, 4);
  IF v_out IS DISTINCT FROM format('P0002|class %s not found|', pg_temp.uid(4, 1)) THEN
    RAISE EXCEPTION 'FAIL 5 draft show: got %', v_out;
  END IF;
  UPDATE public.shows SET status = 'published' WHERE id = pg_temp.uid(1, 1);

  IF pg_temp.dog_state(2) IS DISTINCT FROM 'entries=0 waiting=none forms=0' THEN
    RAISE EXCEPTION 'FAIL 5 a refusal wrote something: %', pg_temp.dog_state(2);
  END IF;
  RAISE NOTICE 'PASS 5 withdrawn dogs and hidden classes, shows and dogs refuse';
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. A full class that takes no wait list
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_out text := pg_temp.join(1, 6);
BEGIN
  IF v_out IS DISTINCT FROM
       '42501|This class is full and is not taking a waitlist: Container Advanced A (MYK9-2685 Trial)|' THEN
    RAISE EXCEPTION 'FAIL 6 expected the no-waitlist refusal, got %', v_out;
  END IF;
  RAISE NOTICE 'PASS 6 a full class with no wait list refuses';
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Cancelled, started and finished classes
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_out text;
BEGIN
  UPDATE public.classes SET status = 'cancelled' WHERE id = pg_temp.uid(7, 1);
  v_out := pg_temp.join(1, 7);
  IF v_out IS DISTINCT FROM
       '42501|This class was cancelled, so it can no longer be entered: Exterior Novice A (MYK9-2685 Trial)|' THEN
    RAISE EXCEPTION 'FAIL 7 cancelled: got %', v_out;
  END IF;

  UPDATE public.classes SET status = 'upcoming' WHERE id = pg_temp.uid(7, 1);
  UPDATE public.entries SET is_in_ring = true WHERE id = pg_temp.uid(8, 7);
  v_out := pg_temp.join(1, 7);
  IF v_out IS DISTINCT FROM
       '42501|This class has already started, so it can no longer be entered online. Contact the show secretary about a late entry: Exterior Novice A (MYK9-2685 Trial)|' THEN
    RAISE EXCEPTION 'FAIL 7 started: got %', v_out;
  END IF;

  UPDATE public.entries SET is_in_ring = false WHERE id = pg_temp.uid(8, 7);
  UPDATE public.classes SET status = 'completed' WHERE id = pg_temp.uid(7, 1);
  v_out := pg_temp.join(1, 7);
  IF v_out IS DISTINCT FROM
       '42501|This class has finished, so it can no longer be entered: Exterior Novice A (MYK9-2685 Trial)|' THEN
    RAISE EXCEPTION 'FAIL 7 finished: got %', v_out;
  END IF;

  IF pg_temp.dog_state(1) IS DISTINCT FROM 'entries=0 waiting=Interior Novice A forms=0' THEN
    RAISE EXCEPTION 'FAIL 7 a refusal wrote something: %', pg_temp.dog_state(1);
  END IF;
  RAISE NOTICE 'PASS 7 cancelled, started and finished classes refuse';
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. The entry window and online entries
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_out text;
  v_show constant uuid := pg_temp.uid(1, 1);
BEGIN
  UPDATE public.shows
     SET entry_close_date = ((now() AT TIME ZONE 'UTC')::date - 1)::timestamp AT TIME ZONE 'UTC'
   WHERE id = v_show;
  v_out := pg_temp.join(1, 4);
  IF v_out IS DISTINCT FROM format('42501|entry period has closed for show %s|', v_show) THEN
    RAISE EXCEPTION 'FAIL 8 closed: got %', v_out;
  END IF;

  UPDATE public.shows
     SET entry_open_date = ((now() AT TIME ZONE 'UTC')::date + 2)::timestamp AT TIME ZONE 'UTC',
         entry_close_date = ((now() AT TIME ZONE 'UTC')::date + 10)::timestamp AT TIME ZONE 'UTC'
   WHERE id = v_show;
  v_out := pg_temp.join(1, 4);
  IF v_out IS DISTINCT FROM format('42501|entry period has not opened for show %s|', v_show) THEN
    RAISE EXCEPTION 'FAIL 8 not open: got %', v_out;
  END IF;

  UPDATE public.shows
     SET entry_open_date = ((now() AT TIME ZONE 'UTC')::date - 10)::timestamp AT TIME ZONE 'UTC',
         online_entries_enabled = false
   WHERE id = v_show;
  v_out := pg_temp.join(1, 4);
  IF v_out IS DISTINCT FROM format('42501|online entries are not open for show %s|', v_show) THEN
    RAISE EXCEPTION 'FAIL 8 online off: got %', v_out;
  END IF;

  IF pg_temp.dog_state(1) IS DISTINCT FROM 'entries=0 waiting=Interior Novice A forms=0' THEN
    RAISE EXCEPTION 'FAIL 8 a refusal wrote something: %', pg_temp.dog_state(1);
  END IF;
  RAISE NOTICE 'PASS 8 closed, not-yet-open and online-off shows refuse';
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. Wiring
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  -- MYK9-2672 added p_handler_name (6 args); the 5-arg signature is dropped.
  v_add constant text := 'public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text)';
BEGIN
  IF NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_add::regprocedure) THEN
    RAISE EXCEPTION 'FAIL 9 add_to_waitlist is not SECURITY DEFINER';
  END IF;
  IF to_regprocedure('public.join_waitlists(uuid, jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL 9 join_waitlists exists; the wizard files through the cart';
  END IF;
  IF has_function_privilege('anon', v_add, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', v_add, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_add, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 9 grants are wrong';
  END IF;
  RAISE NOTICE 'PASS 9 add_to_waitlist runs as definer, executable by authenticated, not anon';
END;
$$;

ROLLBACK;
