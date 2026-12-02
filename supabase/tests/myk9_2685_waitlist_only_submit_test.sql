-- MYK9-2685: a waitlist request never becomes a paid entry without the exhibitor choosing it.
-- Behavioural contract for 20261202031900_myk9_2685_waitlist_only_submit.sql.
--
-- One published show, one trial, three classes with an entry limit of one and wait lists on:
--   03 Interior Novice A     full (another exhibitor's dog)
--   04 Interior Advanced A   full (another exhibitor's dog)
--   05 Container Novice A    open
-- The exhibitor submits as the wizard's "Join waitlist" does: no payment method, every line
-- marked "waitlist_only".
--
--   1. Lines [03, 05]: 05 has room, so the call raises P0001 with HINT 'waitlist_spot_opened'
--      and a sentence naming 05. Nothing is written: no entry, no wait-list row (not even 03's),
--      no submission record, the form untouched.
--   2. Without the key, the same open class is entered as before (control; this fills 05).
--   3. The refused submission key, retried now that 05 is full: both lines are waitlisted, two
--      waiting rows, no entry, and the form's payment method is left as it was (none was sent).
--   4. The key's wiring: the signature and grants are unchanged.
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

-- The wizard's submit for the exhibitor: show 01, form 06, key 07-<key>, no payment method.
CREATE FUNCTION pg_temp.submit(p_dog int, p_classes int[], p_waitlist_only boolean, p_key int)
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.attempt(format(
    'SELECT public.submit_show_entries(%L, %L, %L::jsonb, %L, NULL)',
    pg_temp.uid(1, 1), pg_temp.uid(6, 1),
    (SELECT jsonb_agg(
              jsonb_build_object(
                'dog_id', pg_temp.uid(93, p_dog), 'class_id', pg_temp.uid(c, 1),
                'handler_name', 'MYK9-2685 Exhibitor', 'client_fee_cents', 3000,
                'submission_source', 'self_service')
              || CASE WHEN p_waitlist_only THEN jsonb_build_object('waitlist_only', true)
                      ELSE '{}'::jsonb END
              ORDER BY ord)
       FROM unnest(p_classes) WITH ORDINALITY AS u (c, ord))::text,
    pg_temp.uid(7, p_key)))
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

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT pg_temp.uid(1, 1), 'MYK9-2685 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.uid(90, 1), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.uid(2, 1), pg_temp.uid(1, 1), 'MYK9-2685 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

-- status_source = 'manual' so the auto-derivation trigger leaves the status alone.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries)
VALUES
  (pg_temp.uid(3, 1), pg_temp.uid(2, 1), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1),
  (pg_temp.uid(4, 1), pg_temp.uid(2, 1), 'Interior Advanced A', 'Interior', 'Advanced', 'upcoming', 'manual', 30, 1),
  (pg_temp.uid(5, 1), pg_temp.uid(2, 1), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, 1);

INSERT INTO public.enrollments (id, show_id, handler_id)
VALUES (pg_temp.uid(6, 1), pg_temp.uid(1, 1), pg_temp.uid(91, 1));

-- Dogs 1 and 2 are the exhibitor's; dog 9 is the other exhibitor's and fills 03 and 04.
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.uid(93, 1), 'MYK9-2685 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.uid(91, 1)),
       (pg_temp.uid(93, 2), 'MYK9-2685 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.uid(91, 1)),
       (pg_temp.uid(93, 9), 'MYK9-2685 Dog 9', 'Nueve', 'Beagle', 'active', pg_temp.uid(91, 2));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.uid(93, 1), 'UKC', 'UKC26850001', true),
       (pg_temp.uid(93, 2), 'UKC', 'UKC26850002', true),
       (pg_temp.uid(93, 9), 'UKC', 'UKC26850009', true);

INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
VALUES
  (pg_temp.uid(8, 3), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(3, 1), pg_temp.uid(93, 9),
   pg_temp.uid(91, 2), 'confirmed', 'pending', 30),
  (pg_temp.uid(8, 4), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(4, 1), pg_temp.uid(93, 9),
   pg_temp.uid(91, 2), 'confirmed', 'pending', 30);

SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 1)::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.uid(92, 1), 'role', 'authenticated')::text, true);

-- What the exhibitor's dog 1 holds on the show, as one comparable line.
CREATE FUNCTION pg_temp.dog1_state() RETURNS text LANGUAGE sql AS $$
  SELECT format('entries=%s waiting=%s submission=%s form_method=%s',
    (SELECT count(*) FROM public.entries e
      WHERE e.dog_id = pg_temp.uid(93, 1) AND e.deleted_at IS NULL),
    (SELECT COALESCE(string_agg(c.name, ',' ORDER BY c.name), 'none')
       FROM public.waitlist_entries w JOIN public.classes c ON c.id = w.class_id
      WHERE w.dog_id = pg_temp.uid(93, 1) AND w.status = 'waiting'),
    (SELECT count(*) FROM public.entry_submissions s WHERE s.id = pg_temp.uid(7, 1)),
    (SELECT COALESCE(en.payment_method, 'null') FROM public.enrollments en WHERE en.id = pg_temp.uid(6, 1)))
$$;

-- ---------------------------------------------------------------------------
-- 1. A waitlist request that found room: refused, nothing written
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_out text := pg_temp.submit(1, ARRAY[3, 5], true, 1);
BEGIN
  IF v_out IS DISTINCT FROM
       'P0001|Good news: a spot opened in Container Novice A (MYK9-2685 Trial), so it is no longer a waitlist request. Nothing was entered. Check the price and choose how to pay, or remove the class.|waitlist_spot_opened' THEN
    RAISE EXCEPTION 'FAIL 1 expected the spot-opened refusal, got %', v_out;
  END IF;
  IF pg_temp.dog1_state() IS DISTINCT FROM 'entries=0 waiting=none submission=0 form_method=online' THEN
    RAISE EXCEPTION 'FAIL 1 the refused submission wrote something: %', pg_temp.dog1_state();
  END IF;
  RAISE NOTICE 'PASS 1 a waitlist-only line with room refuses the submission and writes nothing';
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Control: without the key the open class is entered, as before
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_out text := pg_temp.submit(2, ARRAY[5], false, 2);
BEGIN
  IF v_out NOT LIKE 'ok|%'
     OR (substr(v_out, 4)::jsonb->'outcomes'->0->>'outcome') IS DISTINCT FROM 'created' THEN
    RAISE EXCEPTION 'FAIL 2 an unmarked line into an open class was not entered: %', v_out;
  END IF;
  RAISE NOTICE 'PASS 2 an unmarked line into an open class is entered as before';
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. The refused key, retried with every class full: filed, no entry, no method
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_out text := pg_temp.submit(1, ARRAY[3, 5], true, 1);
  v_outcomes text;
BEGIN
  IF v_out NOT LIKE 'ok|%' THEN
    RAISE EXCEPTION 'FAIL 3 the retried waitlist request was refused: %', v_out;
  END IF;
  SELECT string_agg(o->>'outcome', ',') INTO v_outcomes
    FROM jsonb_array_elements(substr(v_out, 4)::jsonb->'outcomes') o;
  IF v_outcomes IS DISTINCT FROM 'waitlisted,waitlisted' THEN
    RAISE EXCEPTION 'FAIL 3 expected both lines waitlisted, got %', v_outcomes;
  END IF;
  IF pg_temp.dog1_state() IS DISTINCT FROM
       'entries=0 waiting=Container Novice A,Interior Novice A submission=1 form_method=online' THEN
    RAISE EXCEPTION 'FAIL 3 unexpected state after the waitlist request: %', pg_temp.dog1_state();
  END IF;
  RAISE NOTICE 'PASS 3 the same key, retried once the class filled, files both requests and enters nothing';
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Wiring: the signature and grants are unchanged
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_fn constant text := 'public.submit_show_entries(uuid, uuid, jsonb, uuid, text, jsonb)';
BEGIN
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'submit_show_entries') <> 1 THEN
    RAISE EXCEPTION 'FAIL 4 submit_show_entries has an overload';
  END IF;
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL 4 submit_show_entries grants changed';
  END IF;
  RAISE NOTICE 'PASS 4 one submit_show_entries, executable by authenticated and service_role only';
END;
$$;

ROLLBACK;
