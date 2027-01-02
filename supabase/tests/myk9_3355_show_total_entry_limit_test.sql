-- MYK9-3355: the server enforces a show's total entry limit (shows.max_total_entries).
-- Behavioural contract for 20261222175300_myk9_3355_show_total_entry_limit.sql.
--
-- One show with a total of 3, one trial, three classes with NO class limit:
--   class 3 takes a wait list, classes 4 and 5 do not. Dog 9 holds a seat in classes 3 and 4.
--
--   1. Below the total (2 of 3): every channel is offered a spot, and no class reads full.
--   2. At the total (3 of 3): a class with no wait list refuses on every channel (denial_reason NULL,
--      the full-class refusal); a class with a wait list wait-lists the exhibitor's dog.
--   3. The show desk may still override, marked as an override.
--   4. class_entry_availability keeps each class's own verdict (no class reads full because of the
--      show), and the wizard's read reports the show's spots left as show_remaining = 0.
--   5. promote_waitlist_entry_internal refuses an offer with the full-class words ('Class is full').
--   6. A withdrawn entry frees a spot; a pending-payment entry holds one.
--   7. No limit (NULL or 0) never reaches; entries in a deleted class do not count.
--   8. Wiring: the helpers are not executable by anon or authenticated; the two recreated reads
--      keep their grants.
--   9. get_show_class_judge_day_availability and get_show_class_availability report the same
--      show_remaining (NULL with no limit).
--  10. request_own_entry_class_change is not refused because the show is at its total.
--  11. Every offer path (manual, automatic, draw) takes the show's capacity lock before a class lock.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

BEGIN;

-- Ids: 00003355 + kind (2 digits) + n (2 digits).
CREATE FUNCTION pg_temp.uid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-00003355' || lpad(kind::text, 2, '0') || lpad(n::text, 2, '0'))::uuid
$$;

-- The exhibitor's profile id (handle_new_user creates it).
CREATE FUNCTION pg_temp.profile() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.uid(92, 1)
$$;

-- evaluate_entry_capacity for dog 1 in one class, as 'outcome/denial_reason/override'.
CREATE FUNCTION pg_temp.decide(p_class int, p_source text, p_override boolean DEFAULT false)
RETURNS text LANGUAGE sql AS $$
  SELECT format('%s/%s/%s', e.outcome, coalesce(e.denial_reason, '-'), e.capacity_override::text)
  FROM public.evaluate_entry_capacity(
    pg_temp.uid(p_class, 1), pg_temp.uid(93, 1), pg_temp.profile(), NULL, p_source, p_override) e
$$;

-- class_entry_availability for the three classes, as 'class:full:block' lines in class order.
CREATE FUNCTION pg_temp.availability() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(
    format('%s:%s:%s',
      CASE a.class_id WHEN pg_temp.uid(3, 1) THEN 3 WHEN pg_temp.uid(4, 1) THEN 4 ELSE 5 END,
      a.class_full::text, coalesce(a.self_service_block, '-')),
    ' ' ORDER BY a.class_id)
  FROM public.class_entry_availability(ARRAY[pg_temp.uid(3, 1), pg_temp.uid(4, 1), pg_temp.uid(5, 1)]) a
$$;

-- show_remaining from both client reads, as 'wizard|cart' (each the distinct values, 'null' for NULL).
CREATE FUNCTION pg_temp.show_remaining() RETURNS text LANGUAGE sql AS $$
  SELECT format('%s|%s',
    (SELECT string_agg(DISTINCT coalesce(a.show_remaining::text, 'null'), ',')
       FROM public.get_show_class_availability(pg_temp.uid(1, 1)) a),
    (SELECT string_agg(DISTINCT coalesce(a.show_remaining::text, 'null'), ',')
       FROM public.get_show_class_judge_day_availability(pg_temp.uid(1, 1)) a))
$$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.uid(90, 1), 'MYK9-3355 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.uid(90, 1);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  (pg_temp.uid(91, 1), 'MYK9-3355', 'Exhibitor', 'myk9-3355-exhibitor@example.test'),
  (pg_temp.uid(91, 2), 'MYK9-3355', 'Other', 'myk9-3355-other@example.test');

-- People first, so handle_new_user adopts the row by email and creates the exhibitor profile.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.uid(92, 1), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-3355-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.uid(92, 1) WHERE id = pg_temp.uid(91, 1);

DO $$
BEGIN
  IF pg_temp.profile() IS NULL THEN
    RAISE EXCEPTION 'FIXTURE handle_new_user did not create the exhibitor profile';
  END IF;
END;
$$;

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, max_total_entries)
SELECT pg_temp.uid(1, 1), 'MYK9-3355 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.uid(90, 1), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, false, 125, 3
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.uid(2, 1), pg_temp.uid(1, 1), 'MYK9-3355 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

-- status_source = 'manual' so the auto-derivation trigger leaves the status alone. No class limit.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.uid(3, 1), pg_temp.uid(2, 1), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, NULL, true),
  (pg_temp.uid(4, 1), pg_temp.uid(2, 1), 'Interior Advanced A', 'Interior', 'Advanced', 'upcoming', 'manual', 30, NULL, false),
  (pg_temp.uid(5, 1), pg_temp.uid(2, 1), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, NULL, false);

-- Dog 1 is the exhibitor's; dogs 8 and 9 belong to the other person.
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.uid(93, 1), 'MYK9-3355 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.uid(91, 1)),
       (pg_temp.uid(93, 8), 'MYK9-3355 Dog 8', 'Ocho', 'Beagle', 'active', pg_temp.uid(91, 2)),
       (pg_temp.uid(93, 9), 'MYK9-3355 Dog 9', 'Nueve', 'Beagle', 'active', pg_temp.uid(91, 2));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.uid(93, 1), 'UKC', 'UKC33550001', true),
       (pg_temp.uid(93, 8), 'UKC', 'UKC33550008', true),
       (pg_temp.uid(93, 9), 'UKC', 'UKC33550009', true);

-- Two seats taken of three: dog 9 in classes 3 and 4.
INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
SELECT pg_temp.uid(8, c), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(c, 1),
       pg_temp.uid(93, 9), pg_temp.uid(91, 2), 'confirmed', 'pending', 30
FROM unnest(ARRAY[3, 4]) AS c;

SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 1)::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.uid(92, 1), 'role', 'authenticated')::text, true);

-- ---------------------------------------------------------------------------
-- 1. Below the total
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF public.show_entry_total_reached(pg_temp.uid(1, 1)) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL 1 two of three should not be reached';
  END IF;
  IF pg_temp.decide(5, 'self_service') IS DISTINCT FROM 'available/-/false'
     OR pg_temp.decide(4, 'organizer') IS DISTINCT FROM 'available/-/false' THEN
    RAISE EXCEPTION 'FAIL 1 below the total: % / %',
      pg_temp.decide(5, 'self_service'), pg_temp.decide(4, 'organizer');
  END IF;
  IF pg_temp.availability() IS DISTINCT FROM '3:false:- 4:false:- 5:false:-' THEN
    RAISE EXCEPTION 'FAIL 1 availability below the total: %', pg_temp.availability();
  END IF;
  RAISE NOTICE 'PASS 1 below the total every class is open';
END;
$$;

-- The third seat: dog 8 in class 5.
-- MYK9-3918: fixture rows are written as the server, not as the signed-in exhibitor.
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
VALUES (pg_temp.uid(8, 5), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(5, 1),
        pg_temp.uid(93, 8), pg_temp.uid(91, 2), 'confirmed', 'pending', 30);
SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 1)::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.uid(92, 1), 'role', 'authenticated')::text, true);

-- ---------------------------------------------------------------------------
-- 2 + 3 + 4 + 5. At the total
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_src text;
  v_wl uuid;
  v_out text;
BEGIN
  IF public.show_entry_total_reached(pg_temp.uid(1, 1)) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL 2 three of three should be reached';
  END IF;

  FOREACH v_src IN ARRAY ARRAY['self_service', 'organizer', 'show_desk'] LOOP
    IF pg_temp.decide(4, v_src) IS DISTINCT FROM 'denied/-/false' THEN
      RAISE EXCEPTION 'FAIL 2 % into a class with no wait list got %', v_src, pg_temp.decide(4, v_src);
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 2a a show at its total refuses a class with no wait list on every channel';

  IF pg_temp.decide(3, 'self_service') IS DISTINCT FROM 'waitlisted/-/false' THEN
    RAISE EXCEPTION 'FAIL 2b a class with a wait list got %', pg_temp.decide(3, 'self_service');
  END IF;
  SELECT we.id INTO v_wl FROM public.waitlist_entries we
   WHERE we.class_id = pg_temp.uid(3, 1) AND we.dog_id = pg_temp.uid(93, 1) AND we.status = 'waiting';
  IF v_wl IS NULL THEN
    RAISE EXCEPTION 'FAIL 2b no wait-list row was written';
  END IF;
  IF (SELECT count(*) FROM public.entries WHERE dog_id = pg_temp.uid(93, 1)) <> 0 THEN
    RAISE EXCEPTION 'FAIL 2b an entry was written for a show at its total';
  END IF;
  RAISE NOTICE 'PASS 2b a show at its total wait-lists a class that takes a wait list';

  IF pg_temp.decide(4, 'show_desk', true) IS DISTINCT FROM 'available/-/true' THEN
    RAISE EXCEPTION 'FAIL 3 the desk override got %', pg_temp.decide(4, 'show_desk', true);
  END IF;
  RAISE NOTICE 'PASS 3 the show desk may override, marked as an override';

  IF pg_temp.availability() IS DISTINCT FROM '3:false:- 4:false:- 5:false:-' THEN
    RAISE EXCEPTION 'FAIL 4 class verdicts at the show total: %', pg_temp.availability();
  END IF;
  IF pg_temp.show_remaining() IS DISTINCT FROM '0|0' THEN
    RAISE EXCEPTION 'FAIL 4 show_remaining at the total: %', pg_temp.show_remaining();
  END IF;
  RAISE NOTICE 'PASS 4 the classes keep their own verdict; the reads say the show has 0 left';

  BEGIN
    PERFORM public.promote_waitlist_entry_internal(v_wl);
    RAISE EXCEPTION 'FAIL 5 an offer was made while the show is at its total';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_out = MESSAGE_TEXT;
    IF v_out IS DISTINCT FROM 'Class is full' THEN
      RAISE;
    END IF;
  END;
  IF (SELECT status FROM public.waitlist_entries WHERE id = v_wl) IS DISTINCT FROM 'waiting' THEN
    RAISE EXCEPTION 'FAIL 5 the refused offer changed the row';
  END IF;
  RAISE NOTICE 'PASS 5 an offer is refused with the full-class words';
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. What counts
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  UPDATE public.entries SET entry_status = 'withdrawn' WHERE id = pg_temp.uid(8, 5);
  IF pg_temp.decide(4, 'self_service') IS DISTINCT FROM 'available/-/false' THEN
    RAISE EXCEPTION 'FAIL 6 a withdrawn entry should free its spot: %', pg_temp.decide(4, 'self_service');
  END IF;
  IF pg_temp.availability() IS DISTINCT FROM '3:false:- 4:false:- 5:false:-' THEN
    RAISE EXCEPTION 'FAIL 6 availability after the withdrawal: %', pg_temp.availability();
  END IF;

  UPDATE public.entries SET entry_status = 'pending-payment' WHERE id = pg_temp.uid(8, 5);
  IF public.show_entry_total_reached(pg_temp.uid(1, 1)) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL 6 a pending-payment entry should hold its spot';
  END IF;
  RAISE NOTICE 'PASS 6 withdrawn frees a spot, pending-payment holds one';
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. No limit, and deleted classes
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  UPDATE public.shows SET max_total_entries = NULL WHERE id = pg_temp.uid(1, 1);
  IF public.show_entry_total_reached(pg_temp.uid(1, 1)) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL 7 no limit should never be reached';
  END IF;
  UPDATE public.shows SET max_total_entries = 0 WHERE id = pg_temp.uid(1, 1);
  IF public.show_entry_total_reached(pg_temp.uid(1, 1)) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL 7 a limit of 0 means no limit';
  END IF;

  UPDATE public.shows SET max_total_entries = 3 WHERE id = pg_temp.uid(1, 1);
  UPDATE public.classes SET deleted_at = now() WHERE id = pg_temp.uid(5, 1);
  IF public.show_entry_total_reached(pg_temp.uid(1, 1)) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL 7 an entry in a deleted class should not count';
  END IF;
  RAISE NOTICE 'PASS 7 no limit never reaches; a deleted class does not count';
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Wiring
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['public.show_entry_total_reached(uuid, uuid, boolean)',
                              'public.show_entry_total_remaining(uuid, uuid, boolean)'] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE') OR has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL 8 % is executable by a client role', v_fn;
    END IF;
  END LOOP;
  FOREACH v_fn IN ARRAY ARRAY['public.get_show_class_judge_day_availability(uuid)',
                              'public.get_show_class_availability(uuid)'] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL 8 the recreated read % lost its grants', v_fn;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 8 the helpers are not client-executable; the two reads keep their grants';
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. The cart read reports the show's spots left; 10. a class change at a full show
-- ---------------------------------------------------------------------------
-- State after 7: class 5 deleted; dog 9 holds classes 3 and 4. Dog 1 (the caller's) takes class 4
-- too, so the show holds 3 of 3.
-- MYK9-3918: fixture rows are written as the server, not as the signed-in exhibitor.
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
VALUES (pg_temp.uid(8, 6), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(4, 1),
        pg_temp.uid(93, 1), pg_temp.uid(91, 1), 'confirmed', 'pending', 30);
SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 1)::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.uid(92, 1), 'role', 'authenticated')::text, true);

DO $$
DECLARE
  v_version integer;
BEGIN
  IF pg_temp.show_remaining() IS DISTINCT FROM '0|0' THEN
    RAISE EXCEPTION 'FAIL 9 show_remaining at the total: %', pg_temp.show_remaining();
  END IF;
  UPDATE public.shows SET max_total_entries = 5 WHERE id = pg_temp.uid(1, 1);
  IF pg_temp.show_remaining() IS DISTINCT FROM '2|2' THEN
    RAISE EXCEPTION 'FAIL 9 show_remaining with two left: %', pg_temp.show_remaining();
  END IF;
  UPDATE public.shows SET max_total_entries = NULL WHERE id = pg_temp.uid(1, 1);
  IF pg_temp.show_remaining() IS DISTINCT FROM 'null|null' THEN
    RAISE EXCEPTION 'FAIL 9 show_remaining with no limit: %', pg_temp.show_remaining();
  END IF;
  RAISE NOTICE 'PASS 9 both reads report the show''s spots left, NULL with no limit';

  -- At the total, the caller asks to move dog 1 from class 4 to class 3: it adds nobody.
  UPDATE public.shows SET max_total_entries = 3 WHERE id = pg_temp.uid(1, 1);
  IF public.show_entry_total_reached(pg_temp.uid(1, 1)) IS NOT TRUE THEN
    RAISE EXCEPTION 'FIXTURE 10 the show should be at its total';
  END IF;
  v_version := public.request_own_entry_class_change(pg_temp.uid(8, 6), pg_temp.uid(3, 1), 'wrong_level');
  IF (SELECT entry_status FROM public.entries WHERE id = pg_temp.uid(8, 6)) IS DISTINCT FROM 'move-up-requested' THEN
    RAISE EXCEPTION 'FAIL 10 the class change at a full show was not recorded';
  END IF;
  RAISE NOTICE 'PASS 10 a class change is not refused because the show is at its total';
END;
$$;

-- ---------------------------------------------------------------------------
-- 11. Every offer path takes the show's capacity lock before its class lock
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_fn text;
  v_src text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['public.promote_waitlist_entry_internal(uuid, integer)',
                              'public.promote_waitlist_entry_from_cron(uuid)',
                              'private.run_entry_draw_seeded_inner(uuid, text)'] LOOP
    v_src := pg_get_functiondef(v_fn::regprocedure);
    IF position('showcapacity:' IN v_src) = 0 THEN
      RAISE EXCEPTION 'FAIL 11 % takes no show capacity lock', v_fn;
    END IF;
    IF position('showcapacity:' IN v_src) > position('hashtext(v_wl.class_id::text)' IN v_src)
       AND position('hashtext(v_wl.class_id::text)' IN v_src) > 0 THEN
      RAISE EXCEPTION 'FAIL 11 % takes its class lock before the show lock', v_fn;
    END IF;
    IF position('showcapacity:' IN v_src) > position('v_req.class_id::text' IN v_src)
       AND position('v_req.class_id::text' IN v_src) > 0 THEN
      RAISE EXCEPTION 'FAIL 11 % takes a class lock before the show lock', v_fn;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 11 every offer path locks the show before any class';
END;
$$;

ROLLBACK;
