-- MYK9-3672: a trial can have its own entry limit (trials.max_total_entries).
-- Behavioural contract for 20261227224700_myk9_3672_trial_entry_limit.sql.
--
-- One show, no show limit, two trials, no class limits. Trial 1 has a limit of 2 and holds dogs 8 and
-- 9 in class 4; class 3 (trial 1) takes a wait list, class 4 does not. Class 5 is in trial 2 (no limit).
--
--   1. At the limit: trial 1's classes are full on every channel; trial 2 stays open.
--   2. A class with a wait list wait-lists; an offer is refused with 'Class is full'.
--   3. The show desk may override, marked as an override.
--   4. Both client reads report trial_remaining per trial (NULL with no limit); class_full stays the
--      class's own; the public read says full.
--   5. A move into the full trial is refused (hint trial_full); a move inside it, or out of it, is not.
--   6. A withdrawn entry frees a spot; no limit (NULL or 0) never reaches; a deleted class is not counted.
--   7. The show's own limit still applies when the trial has room.
--   8. A mail-in head is not announced while its trial is full.
--   9. create_show_with_children stores the limit; blank or absent is no limit.
--  10. The secretary's change (move_up_entry): into another full trial is refused (hint trial_full);
--      inside a trial over its limit it goes through. The manager read counts every cart hold,
--      the manager's own too, and answers nobody who does not run the show.
--  11. The helpers are not client-executable; the client functions keep theirs.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh) or locally with `pnpm qa:sql-local`.

BEGIN;

-- Ids: 00003672 + kind (2 digits) + n (2 digits).
CREATE FUNCTION pg_temp.uid(kind int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-00003672' || lpad(kind::text, 2, '0') || lpad(n::text, 2, '0'))::uuid
$$;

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

-- 'class:trial_remaining:class_full' from each client read, in class order.
CREATE FUNCTION pg_temp.trial_remaining() RETURNS text LANGUAGE sql AS $$
  SELECT format('%s|%s',
    (SELECT string_agg(format('%s:%s:%s', CASE a.class_id WHEN pg_temp.uid(3, 1) THEN 3 WHEN pg_temp.uid(4, 1) THEN 4 ELSE 5 END,
              coalesce(a.trial_remaining::text, 'null'), left(a.class_full::text, 1)), ' ' ORDER BY a.class_id)
       FROM public.get_show_class_availability(pg_temp.uid(1, 1)) a),
    (SELECT string_agg(format('%s:%s:%s', CASE a.trial_id WHEN pg_temp.uid(2, 1) THEN 't1' WHEN pg_temp.uid(2, 2) THEN 't2' END,
              coalesce(a.trial_remaining::text, 'null'), left(a.class_full::text, 1)), ' ' ORDER BY a.class_id)
       FROM public.get_show_class_judge_day_availability(pg_temp.uid(1, 1)) a))
$$;

CREATE FUNCTION pg_temp.public_full() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(format('%s:%s:%s', left(f."full"::text, 1), left(f.waitlist_open::text, 1), left(f.show_full::text, 1)),
                    ' ' ORDER BY f.class_id)
  FROM public.get_public_show_fullness(pg_temp.uid(1, 1)) f
$$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.uid(90, 1), 'MYK9-3672 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.uid(90, 1);

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  (pg_temp.uid(91, 1), 'MYK9-3672', 'Exhibitor', 'myk9-3672-exhibitor@example.test'),
  (pg_temp.uid(91, 2), 'MYK9-3672', 'Other', 'myk9-3672-other@example.test');

-- People first, so handle_new_user adopts the row by email and creates the exhibitor profile.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.uid(92, 1), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-3672-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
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
                          allow_same_day_move_ups, waitlist_auto_offer,
                          default_judge_day_capacity, max_total_entries)
SELECT pg_temp.uid(1, 1), 'MYK9-3672 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.uid(90, 1), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, false, true, true, 125, NULL
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone, max_total_entries)
VALUES (pg_temp.uid(2, 1), pg_temp.uid(1, 1), 'Trial 1', (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC', 2),
       (pg_temp.uid(2, 2), pg_temp.uid(1, 1), 'Trial 2', (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC', NULL);

-- status_source = 'manual' so the auto-derivation trigger leaves the status alone. No class limit.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.uid(3, 1), pg_temp.uid(2, 1), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, NULL, true),
  (pg_temp.uid(4, 1), pg_temp.uid(2, 1), 'Interior Advanced A', 'Interior', 'Advanced', 'upcoming', 'manual', 30, NULL, false),
  (pg_temp.uid(5, 1), pg_temp.uid(2, 2), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, NULL, false);

-- Dog 1 is the exhibitor's; dogs 8 and 9 belong to the other person.
INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.uid(93, 1), 'MYK9-3672 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.uid(91, 1)),
       (pg_temp.uid(93, 8), 'MYK9-3672 Dog 8', 'Ocho', 'Beagle', 'active', pg_temp.uid(91, 2)),
       (pg_temp.uid(93, 9), 'MYK9-3672 Dog 9', 'Nueve', 'Beagle', 'active', pg_temp.uid(91, 2));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.uid(93, 1), 'UKC', 'UKC36720001', true),
       (pg_temp.uid(93, 8), 'UKC', 'UKC36720008', true),
       (pg_temp.uid(93, 9), 'UKC', 'UKC36720009', true);

INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
SELECT pg_temp.uid(8, d), pg_temp.uid(1, 1), pg_temp.uid(2, 1), pg_temp.uid(4, 1),
       pg_temp.uid(93, d), pg_temp.uid(91, 2), 'confirmed', 'pending', 30
FROM unnest(ARRAY[8, 9]) AS d;

SELECT set_config('request.jwt.claim.sub', pg_temp.uid(92, 1)::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.uid(92, 1), 'role', 'authenticated')::text, true);

-- ---------------------------------------------------------------------------
-- 1 to 4. At the trial's limit
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_src text;
  v_wl uuid;
  v_out text;
BEGIN
  FOREACH v_src IN ARRAY ARRAY['self_service', 'organizer', 'show_desk'] LOOP
    IF pg_temp.decide(4, v_src) IS DISTINCT FROM 'denied/-/false' THEN
      RAISE EXCEPTION 'FAIL 1 % into a full trial got %', v_src, pg_temp.decide(4, v_src);
    END IF;
    IF pg_temp.decide(5, v_src) IS DISTINCT FROM 'available/-/false' THEN
      RAISE EXCEPTION 'FAIL 1 % into the other trial got %', v_src, pg_temp.decide(5, v_src);
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 1 a full trial refuses on every channel; the other trial stays open';

  IF pg_temp.decide(3, 'self_service') IS DISTINCT FROM 'waitlisted/-/false' THEN
    RAISE EXCEPTION 'FAIL 2 a class with a wait list got %', pg_temp.decide(3, 'self_service');
  END IF;
  SELECT we.id INTO v_wl FROM public.waitlist_entries we
   WHERE we.class_id = pg_temp.uid(3, 1) AND we.dog_id = pg_temp.uid(93, 1) AND we.status = 'waiting';
  BEGIN
    PERFORM public.promote_waitlist_entry_internal(v_wl);
    RAISE EXCEPTION 'FAIL 2 an offer was made while the trial is full';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS v_out = MESSAGE_TEXT;
    IF v_out IS DISTINCT FROM 'Class is full' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 2 a full trial wait-lists, and makes no offer';

  IF pg_temp.decide(4, 'show_desk', true) IS DISTINCT FROM 'available/-/true' THEN
    RAISE EXCEPTION 'FAIL 3 the desk override got %', pg_temp.decide(4, 'show_desk', true);
  END IF;
  RAISE NOTICE 'PASS 3 the show desk may enter anyway';

  IF pg_temp.trial_remaining() IS DISTINCT FROM '3:0:f 4:0:f 5:null:f|t1:0:f t1:0:f t2:null:f' THEN
    RAISE EXCEPTION 'FAIL 4 the client reads: %', pg_temp.trial_remaining();
  END IF;
  IF pg_temp.public_full() IS DISTINCT FROM 't:t:f t:f:f f:f:f' THEN
    RAISE EXCEPTION 'FAIL 4 the public read: %', pg_temp.public_full();
  END IF;
  RAISE NOTICE 'PASS 4 the reads say trial 1 has no spot and trial 2 has no limit';
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Class changes
-- ---------------------------------------------------------------------------
INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
VALUES (pg_temp.uid(8, 1), pg_temp.uid(1, 1), pg_temp.uid(2, 2), pg_temp.uid(5, 1),
        pg_temp.uid(93, 1), pg_temp.uid(91, 1), 'confirmed', 'pending', 30);

DO $$
DECLARE
  v_hint text;
BEGIN
  BEGIN
    PERFORM public.request_own_entry_class_change(pg_temp.uid(8, 1), pg_temp.uid(4, 1), 'wrong_level');
    RAISE EXCEPTION 'FAIL 5 a move into a full trial was taken';
  EXCEPTION WHEN invalid_parameter_value THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    IF v_hint IS DISTINCT FROM 'trial_full' THEN RAISE; END IF;
  END;

  -- Dog 1 now holds one of trial 1's two spots, in class 4: a move inside the trial adds nobody.
  UPDATE public.entries SET entry_status = 'withdrawn' WHERE id = pg_temp.uid(8, 9);
  UPDATE public.entries SET class_id = pg_temp.uid(4, 1), trial_id = pg_temp.uid(2, 1)
   WHERE id = pg_temp.uid(8, 1);
  IF public.trial_entry_total_reached(pg_temp.uid(2, 1)) IS NOT TRUE THEN
    RAISE EXCEPTION 'FIXTURE 5 the trial should be full';
  END IF;
  PERFORM public.request_own_entry_class_change(pg_temp.uid(8, 1), pg_temp.uid(3, 1), 'wrong_level');
  IF (SELECT entry_status FROM public.entries WHERE id = pg_temp.uid(8, 1)) IS DISTINCT FROM 'move-up-requested' THEN
    RAISE EXCEPTION 'FAIL 5 a move inside a full trial was not recorded';
  END IF;

  UPDATE public.entries SET entry_status = 'confirmed', move_up_requested = false,
         class_change_target_class_id = NULL, class_change_reason = NULL, class_change_requested_at = NULL
   WHERE id = pg_temp.uid(8, 1);
  PERFORM public.request_own_entry_class_change(pg_temp.uid(8, 1), pg_temp.uid(5, 1), 'wrong_level');
  RAISE NOTICE 'PASS 5 only a move into another, full trial is refused';
END;
$$;

-- ---------------------------------------------------------------------------
-- 6 + 7. What counts, and the show's own limit
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  DELETE FROM public.waitlist_entries WHERE class_id = pg_temp.uid(3, 1);
  UPDATE public.entries SET entry_status = 'withdrawn' WHERE id = pg_temp.uid(8, 8);
  IF public.trial_entry_total_remaining(pg_temp.uid(2, 1)) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FAIL 6 a withdrawn entry should free its spot: %',
      public.trial_entry_total_remaining(pg_temp.uid(2, 1));
  END IF;
  UPDATE public.entries SET entry_status = 'pending-payment' WHERE id = pg_temp.uid(8, 8);
  IF public.trial_entry_total_reached(pg_temp.uid(2, 1)) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL 6 a pending-payment entry should hold its spot';
  END IF;
  UPDATE public.classes SET deleted_at = now() WHERE id = pg_temp.uid(4, 1);
  IF public.trial_entry_total_remaining(pg_temp.uid(2, 1)) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'FAIL 6 a deleted class should not count';
  END IF;
  UPDATE public.classes SET deleted_at = NULL WHERE id = pg_temp.uid(4, 1);
  UPDATE public.trials SET max_total_entries = 0 WHERE id = pg_temp.uid(2, 1);
  IF public.trial_entry_total_reached(pg_temp.uid(2, 1)) IS NOT FALSE
     OR public.trial_entry_total_remaining(pg_temp.uid(2, 2)) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL 6 0 or NULL means no limit';
  END IF;
  RAISE NOTICE 'PASS 6 the count matches the class count, and no limit never fills';

  UPDATE public.trials SET max_total_entries = 50 WHERE id = pg_temp.uid(2, 1);
  UPDATE public.shows SET max_total_entries = 2 WHERE id = pg_temp.uid(1, 1);
  IF pg_temp.decide(3, 'organizer') IS NOT DISTINCT FROM 'available/-/false' THEN
    RAISE EXCEPTION 'FAIL 7 the show limit stopped applying';
  END IF;
  UPDATE public.shows SET max_total_entries = NULL WHERE id = pg_temp.uid(1, 1);
  RAISE NOTICE 'PASS 7 whichever limit fills first stops the entry';
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. The mail-in head
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_wl uuid;
BEGIN
  DELETE FROM public.waitlist_entries WHERE class_id = pg_temp.uid(3, 1);
  INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
  VALUES (pg_temp.uid(3, 1), pg_temp.profile(), pg_temp.uid(93, 1), 1, 'mail_in')
  RETURNING id INTO v_wl;
  UPDATE public.trials SET max_total_entries = 2 WHERE id = pg_temp.uid(2, 1);
  IF public.notify_mail_in_waitlist_head(v_wl) IS DISTINCT FROM 'no_spot' THEN
    RAISE EXCEPTION 'FAIL 8 a full trial announced a spot';
  END IF;
  UPDATE public.trials SET max_total_entries = NULL WHERE id = pg_temp.uid(2, 1);
  IF public.notify_mail_in_waitlist_head(v_wl) = 'no_spot' THEN
    RAISE EXCEPTION 'FAIL 8 a trial with no limit announced nothing';
  END IF;
  RAISE NOTICE 'PASS 8 a full trial announces no spot';
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. Setup stores the limit
-- ---------------------------------------------------------------------------
INSERT INTO public.user_roles (user_id, auth_user_id, role_id, is_active)
SELECT pg_temp.uid(91, 1), pg_temp.uid(92, 1), r.id, true FROM public.roles r WHERE r.name = 'site_admin';

DO $$
BEGIN
  PERFORM public.create_show_with_children(
    jsonb_build_object('id', pg_temp.uid(1, 2), 'club_id', pg_temp.uid(90, 1), 'name', 'Setup Show',
      'organization', 'AKC', 'start_date', current_date::text, 'end_date', current_date::text,
      'accept_check_payments', true, 'accept_cash_payments', true),
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.uid(2, 3), 'name', 'T1', 'date', current_date::text, 'max_total_entries', 60),
      jsonb_build_object('id', pg_temp.uid(2, 4), 'name', 'T2', 'date', current_date::text, 'max_total_entries', NULL),
      jsonb_build_object('id', pg_temp.uid(2, 5), 'name', 'T3', 'date', current_date::text)),
    '[]'::jsonb, NULL);
  IF (SELECT string_agg(coalesce(max_total_entries::text, 'null'), ',' ORDER BY name)
        FROM public.trials WHERE show_id = pg_temp.uid(1, 2)) IS DISTINCT FROM '60,null,null' THEN
    RAISE EXCEPTION 'FAIL 9 setup did not store the trial limits';
  END IF;
  RAISE NOTICE 'PASS 9 setup stores the limit, blank is no limit';
END;
$$;

-- ---------------------------------------------------------------------------
-- 10. The secretary's own change, and the manager read (the caller is a site admin since part 9)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_hint text;
  v_cart uuid := pg_temp.uid(70, 1);
BEGIN
  DELETE FROM public.waitlist_entries WHERE class_id = pg_temp.uid(3, 1);
  -- Trial 1 holds dogs 1 and 8 against a limit of 1; dog 9 is in trial 2.
  UPDATE public.entries SET entry_status = 'confirmed', move_up_requested = false,
         class_change_target_class_id = NULL, class_change_reason = NULL, class_change_requested_at = NULL,
         class_id = pg_temp.uid(4, 1), trial_id = pg_temp.uid(2, 1)
   WHERE id IN (pg_temp.uid(8, 1), pg_temp.uid(8, 8));
  UPDATE public.entries SET entry_status = 'confirmed', class_id = pg_temp.uid(5, 1), trial_id = pg_temp.uid(2, 2)
   WHERE id = pg_temp.uid(8, 9);
  UPDATE public.trials SET max_total_entries = 1 WHERE id = pg_temp.uid(2, 1);

  BEGIN
    PERFORM public.move_up_entry(pg_temp.uid(8, 9), pg_temp.uid(3, 1), pg_temp.uid(80, 9), NULL);
    RAISE EXCEPTION 'FAIL 10 a change into a full trial went through';
  EXCEPTION WHEN invalid_parameter_value THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    IF v_hint IS DISTINCT FROM 'trial_full' THEN RAISE; END IF;
  END;

  PERFORM public.move_up_entry(pg_temp.uid(8, 1), pg_temp.uid(3, 1), pg_temp.uid(80, 1), NULL);
  IF (SELECT entry_status FROM public.entries WHERE id = pg_temp.uid(80, 1)) IS DISTINCT FROM 'confirmed' THEN
    RAISE EXCEPTION 'FAIL 10 a change inside a trial over its limit did not go through';
  END IF;

  -- The class's own limit still stops a change inside the trial.
  UPDATE public.classes SET max_entries = 1 WHERE id = pg_temp.uid(3, 1);
  BEGIN
    PERFORM public.move_up_entry(pg_temp.uid(8, 8), pg_temp.uid(3, 1), pg_temp.uid(80, 8), NULL);
    RAISE EXCEPTION 'FAIL 10 a change into a full class went through';
  EXCEPTION WHEN invalid_parameter_value THEN
    GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
    IF v_hint IS DISTINCT FROM 'class_full' THEN RAISE; END IF;
  END;
  UPDATE public.classes SET max_entries = NULL WHERE id = pg_temp.uid(3, 1);

  -- Limit 3, two entries, and the manager's own checkout holds the third spot.
  UPDATE public.trials SET max_total_entries = 3 WHERE id = pg_temp.uid(2, 1);
  INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, expires_at)
  VALUES (v_cart, pg_temp.profile(), pg_temp.uid(1, 1), 'active', now() + interval '1 hour');
  INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents)
  VALUES (pg_temp.uid(71, 1), v_cart, pg_temp.uid(93, 9), pg_temp.uid(4, 1), 3000);
  INSERT INTO public.cart_spot_holds (cart_id, cart_item_id, class_id, expires_at)
  VALUES (v_cart, pg_temp.uid(71, 1), pg_temp.uid(4, 1), now() + interval '30 minutes');
  IF (SELECT max(a.trial_remaining) FROM public.get_show_class_availability(pg_temp.uid(1, 1)) a) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'FIXTURE 10 the cart''s read should leave out the caller''s own hold';
  END IF;
  IF (SELECT string_agg(format('%s:%s', m.trial_id, m.trial_remaining), ' ')
        FROM public.get_show_trial_capacity_for_manager(pg_temp.uid(1, 1)) m)
     IS DISTINCT FROM format('%s:0', pg_temp.uid(2, 1)) THEN
    RAISE EXCEPTION 'FAIL 10 the manager read should count every hold and list only limited trials';
  END IF;

  UPDATE public.user_roles SET is_active = false WHERE auth_user_id = pg_temp.uid(92, 1);
  IF EXISTS (SELECT 1 FROM public.get_show_trial_capacity_for_manager(pg_temp.uid(1, 1))) THEN
    RAISE EXCEPTION 'FAIL 10 the manager read answered someone who does not run the show';
  END IF;
  RAISE NOTICE 'PASS 10 the secretary''s change and the manager read follow the trial''s limit';
END;
$$;

-- ---------------------------------------------------------------------------
-- 11. Wiring
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['public.trial_entry_total_reached(uuid, uuid, boolean)',
                              'public.trial_entry_total_remaining(uuid, uuid, boolean)'] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE') OR has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL 11 % is executable by a client role', v_fn;
    END IF;
  END LOOP;
  FOREACH v_fn IN ARRAY ARRAY['public.get_show_trial_capacity_for_manager(uuid)',
                              'public.move_up_entry(uuid, uuid, uuid, text)',
                              'public.get_show_class_judge_day_availability(uuid)',
                              'public.get_show_class_availability(uuid)'] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL 11 % has the wrong grants', v_fn;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 11 the helpers are not client-executable; the client functions keep their grants';
END;
$$;

ROLLBACK;
