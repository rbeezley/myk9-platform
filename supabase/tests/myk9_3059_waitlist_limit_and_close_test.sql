-- MYK9-3059: a wait-list size and closing time for the show, enforced by the server.
-- Behavioural contract for 20261215043300_myk9_3059_waitlist_limit_and_close.sql.
--
-- One published show, one trial, three classes with an entry limit of one, all full (dog 9),
-- wait lists on. The exhibitor joins one add_to_waitlist call at a time.
--
--   1. Size 1: the first dog joins; the second is refused as full and nothing is written.
--   2. A retry by the dog already on the full list returns its own row, not a refusal.
--   3. Size 2: the second dog joins. Size NULL: no limit.
--   4. evaluate_entry_capacity (every channel) denies with 'wait list is full'.
--   5. A withdrawn row does not count toward the size.
--   6. Closing time: a past day closes it (refused, denial 'wait list has closed'), a future day does not.
--   7. class_allows_waitlist follows the state; class_waitlist_switch does not.
--   8. Wiring: the new functions are not executable by anon or authenticated.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

BEGIN;

-- Ids: 00003059 + kind (2 digits) + n (2 digits).
CREATE FUNCTION pg_temp.uid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-00003059' || lpad(kind::text, 2, '0') || lpad(n::text, 2, '0'))::uuid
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
VALUES (pg_temp.uid(90, 1), 'MYK9-3059 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.uid(90, 1);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  (pg_temp.uid(91, 1), 'MYK9-3059', 'Exhibitor', 'myk9-3059-exhibitor@example.test'),
  (pg_temp.uid(91, 2), 'MYK9-3059', 'Other', 'myk9-3059-other@example.test');

-- People first, so handle_new_user adopts the row by email and creates the exhibitor profile.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.uid(92, 1), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-3059-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.uid(92, 1) WHERE id = pg_temp.uid(91, 1);

-- The other exhibitor, who holds dog 9's wait-list row in case 4.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.uid(92, 2), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-3059-other@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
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
SELECT pg_temp.uid(1, 1), 'MYK9-3059 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.uid(90, 1), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.uid(2, 1), pg_temp.uid(1, 1), 'MYK9-3059 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

-- status_source = 'manual' so the auto-derivation trigger leaves the status alone.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.uid(3, 1), pg_temp.uid(2, 1), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, NULL),
  (pg_temp.uid(4, 1), pg_temp.uid(2, 1), 'Interior Advanced A', 'Interior', 'Advanced', 'upcoming', 'manual', 30, 1, NULL),
  (pg_temp.uid(5, 1), pg_temp.uid(2, 1), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, 1, NULL);

-- Dogs 1 and 2 are the exhibitor's; dogs 8 and 9 are the other exhibitor's. Dog 9 fills 03, 04,
-- 06 and 07; dog 8 fills 08.
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.uid(93, 1), 'MYK9-3059 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.uid(91, 1)),
       (pg_temp.uid(93, 2), 'MYK9-3059 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.uid(91, 1)),
       (pg_temp.uid(93, 8), 'MYK9-3059 Dog 8', 'Ocho', 'Beagle', 'active', pg_temp.uid(91, 2)),
       (pg_temp.uid(93, 9), 'MYK9-3059 Dog 9', 'Nueve', 'Beagle', 'active', pg_temp.uid(91, 2));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.uid(93, 1), 'UKC', 'UKC30590001', true),
       (pg_temp.uid(93, 2), 'UKC', 'UKC30590002', true),
       (pg_temp.uid(93, 8), 'UKC', 'UKC30590008', true),
       (pg_temp.uid(93, 9), 'UKC', 'UKC30590009', true);

INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
SELECT pg_temp.uid(8, c), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(c, 1),
       pg_temp.uid(93, 9), pg_temp.uid(91, 2), 'confirmed', 'pending', 30
FROM unnest(ARRAY[3, 4, 5]) AS c;

SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 1)::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.uid(92, 1), 'role', 'authenticated')::text, true);


-- ---------------------------------------------------------------------------
-- 1 + 2 + 3. Size
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_first text;
  v_out text;
BEGIN
  UPDATE public.shows SET waitlist_limit = 1 WHERE id = pg_temp.uid(1, 1);

  v_first := pg_temp.join(1, 3);
  IF v_first NOT LIKE 'ok|%' THEN
    RAISE EXCEPTION 'FAIL 1 the first dog could not join: %', v_first;
  END IF;

  v_out := pg_temp.join(2, 4);
  IF v_out IS DISTINCT FROM
       '42501|The waitlist for this show is full: Interior Advanced A (MYK9-3059 Trial)|' THEN
    RAISE EXCEPTION 'FAIL 1 expected the full refusal, got %', v_out;
  END IF;
  IF pg_temp.dog_state(2) IS DISTINCT FROM 'entries=0 waiting=none forms=0' THEN
    RAISE EXCEPTION 'FAIL 1 the refusal wrote something: %', pg_temp.dog_state(2);
  END IF;
  RAISE NOTICE 'PASS 1 a full wait list refuses the next dog and writes nothing';

  v_out := pg_temp.join(1, 3);
  IF v_out IS DISTINCT FROM v_first THEN
    RAISE EXCEPTION 'FAIL 2 a retry returned %, expected %', v_out, v_first;
  END IF;
  RAISE NOTICE 'PASS 2 a dog already on the full list gets its own row back';

  UPDATE public.shows SET waitlist_limit = 2 WHERE id = pg_temp.uid(1, 1);
  v_out := pg_temp.join(2, 4);
  IF v_out NOT LIKE 'ok|%' THEN
    RAISE EXCEPTION 'FAIL 3 size 2 should take the second dog: %', v_out;
  END IF;
  RAISE NOTICE 'PASS 3 raising the size lets the next dog in';
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. evaluate_entry_capacity denies on every channel; 7. the readers follow
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_row record;
BEGIN
  -- Two rows on a size of 2: full.
  IF public.show_waitlist_state(pg_temp.uid(1, 1)) IS DISTINCT FROM 'full' THEN
    RAISE EXCEPTION 'FAIL 4 expected full, got %', public.show_waitlist_state(pg_temp.uid(1, 1));
  END IF;

  FOR v_row IN
    SELECT s.src, e.outcome, e.denial_reason
    FROM unnest(ARRAY['self_service', 'organizer']) AS s(src)
    CROSS JOIN LATERAL public.evaluate_entry_capacity(
      pg_temp.uid(5, 1), pg_temp.uid(93, 1), pg_temp.profile(), NULL, s.src, false) e
  LOOP
    IF v_row.outcome IS DISTINCT FROM 'denied' OR v_row.denial_reason IS DISTINCT FROM 'wait list is full' THEN
      RAISE EXCEPTION 'FAIL 4 % got % / %', v_row.src, v_row.outcome, v_row.denial_reason;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 4 evaluate_entry_capacity denies a new wait-list row on every channel';

  IF public.class_allows_waitlist(pg_temp.uid(5, 1)) IS NOT FALSE
     OR public.class_waitlist_switch(pg_temp.uid(5, 1)) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL 7 full: allows=% switch=%',
      public.class_allows_waitlist(pg_temp.uid(5, 1)), public.class_waitlist_switch(pg_temp.uid(5, 1));
  END IF;
  UPDATE public.shows SET waitlist_limit = NULL WHERE id = pg_temp.uid(1, 1);
  IF public.class_allows_waitlist(pg_temp.uid(5, 1)) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL 7 no limit: the class should take a wait list again';
  END IF;
  RAISE NOTICE 'PASS 7 class_allows_waitlist follows the show wait list; the switch does not';
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. A withdrawn row does not count
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  UPDATE public.shows SET waitlist_limit = 2 WHERE id = pg_temp.uid(1, 1);
  IF public.show_waitlist_state(pg_temp.uid(1, 1)) IS DISTINCT FROM 'full' THEN
    RAISE EXCEPTION 'FAIL 5 two waiting rows on a size of 2 should be full';
  END IF;
  UPDATE public.waitlist_entries SET status = 'withdrawn'
   WHERE dog_id = pg_temp.uid(93, 1) AND class_id = pg_temp.uid(3, 1);
  IF public.show_waitlist_state(pg_temp.uid(1, 1)) IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'FAIL 5 a withdrawn row should not count';
  END IF;
  RAISE NOTICE 'PASS 5 a withdrawn row does not count toward the size';
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Closing time
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_out text;
  v_row record;
BEGIN
  UPDATE public.shows
     SET waitlist_limit = NULL,
         waitlist_close_date = ((now() AT TIME ZONE 'UTC')::date - 1)::timestamp AT TIME ZONE 'UTC',
         waitlist_close_time = '17:00'
   WHERE id = pg_temp.uid(1, 1);
  IF public.show_waitlist_state(pg_temp.uid(1, 1)) IS DISTINCT FROM 'closed' THEN
    RAISE EXCEPTION 'FAIL 6 a past closing day should close the wait list';
  END IF;
  v_out := pg_temp.join(1, 5);
  IF v_out IS DISTINCT FROM
       '42501|The waitlist for this show has closed: Container Novice A (MYK9-3059 Trial)|' THEN
    RAISE EXCEPTION 'FAIL 6 expected the closed refusal, got %', v_out;
  END IF;
  SELECT e.outcome, e.denial_reason INTO v_row
  FROM public.evaluate_entry_capacity(pg_temp.uid(5, 1), pg_temp.uid(93, 1), pg_temp.profile(), NULL, 'organizer', false) e;
  IF v_row.denial_reason IS DISTINCT FROM 'wait list has closed' THEN
    RAISE EXCEPTION 'FAIL 6 evaluate said %', v_row.denial_reason;
  END IF;

  UPDATE public.shows
     SET waitlist_close_date = ((now() AT TIME ZONE 'UTC')::date + 3)::timestamp AT TIME ZONE 'UTC'
   WHERE id = pg_temp.uid(1, 1);
  IF public.show_waitlist_state(pg_temp.uid(1, 1)) IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'FAIL 6 a future closing day should leave it open';
  END IF;
  v_out := pg_temp.join(1, 5);
  IF v_out NOT LIKE 'ok|%' THEN
    RAISE EXCEPTION 'FAIL 6 before the closing time the dog should join: %', v_out;
  END IF;
  RAISE NOTICE 'PASS 6 the closing time closes the wait list';
END;
$$;

-- ---------------------------------------------------------------------------
-- 6b. No separate closing time: the wait list closes with entries, for every channel
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_row record;
BEGIN
  UPDATE public.shows
     SET waitlist_close_date = NULL, waitlist_close_time = NULL,
         entry_close_date = ((now() AT TIME ZONE 'UTC')::date - 1)::timestamp AT TIME ZONE 'UTC',
         entry_close_time = '17:00'
   WHERE id = pg_temp.uid(1, 1);
  IF public.show_waitlist_state(pg_temp.uid(1, 1)) IS DISTINCT FROM 'closed' THEN
    RAISE EXCEPTION 'FAIL 6b entries closed yesterday, so the wait list should be closed';
  END IF;
  SELECT e.outcome, e.denial_reason INTO v_row
  FROM public.evaluate_entry_capacity(pg_temp.uid(5, 1), pg_temp.uid(93, 2), pg_temp.profile(), NULL, 'show_desk', false) e;
  IF v_row.denial_reason IS DISTINCT FROM 'wait list has closed' THEN
    RAISE EXCEPTION 'FAIL 6b show desk got %', v_row.denial_reason;
  END IF;
  RAISE NOTICE 'PASS 6b a blank closing time closes the wait list with entries';

  -- A waitlist closing time AFTER the entry close never keeps the wait list open.
  UPDATE public.shows
     SET waitlist_close_date = ((now() AT TIME ZONE 'UTC')::date + 30)::timestamp AT TIME ZONE 'UTC',
         waitlist_close_time = '17:00'
   WHERE id = pg_temp.uid(1, 1);
  IF public.show_waitlist_state(pg_temp.uid(1, 1)) IS DISTINCT FROM 'closed' THEN
    RAISE EXCEPTION 'FAIL 6c a later waitlist close must not outlive the entry close';
  END IF;
  RAISE NOTICE 'PASS 6c the wait list ends no later than entries do';
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Wiring
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['public.show_waitlist_state(uuid)', 'public.class_waitlist_switch(uuid)'] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE') OR has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL 8 % is executable by a client role', v_fn;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 8 the new functions are not client-executable';
END;
$$;

ROLLBACK;
