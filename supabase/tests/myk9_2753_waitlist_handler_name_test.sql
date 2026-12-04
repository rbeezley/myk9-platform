-- MYK9-2753 (migration 20261204031700): a typed handler name survives the wait list.
--
-- One published show, one trial, three classes with an entry limit of one, each filled by
-- another exhibitor's dog (409), all taking a wait list:
--   C1 dog 401 joins by add_to_waitlist with a typed name, no handler id
--   C2 dog 402 joins by add_to_waitlist with the owner as handler id and no typed name
--   C3 dog 403 is a paid cart line with a typed name that the full class turns away
--   C4 (limit two, one taken) and C5 (limit one, full): dog 404 is entered in both by one
--      submit_show_entries call (a mixed non-card submission) with a typed name
-- Then each class gets a second spot and each wait-list row is offered
-- (promote_waitlist_entry_internal), which creates the entry the claim pays (MYK9-2681).
--
-- N1 add_to_waitlist keeps the typed name, trimmed, on the wait-list row
-- N2 a retry with another name returns the row unchanged
-- N3 owner handles: handler id kept, no name
-- N4 a name over 200 characters is refused and writes no row
-- N5 a paid line turned away at payment ('waitlisted') carries its typed name to the row
-- N6 the offered entry's handler is the typed name, handler_id NULL
-- N7 owner handles: the offered entry keeps handler_id and gets no name (unchanged)
-- N8 the paid-path wait-list row's offered entry carries the typed name
-- N9 wiring: the 5-argument add_to_waitlist is gone; the 6-argument one is SECURITY DEFINER,
--    executable by authenticated and service_role, not anon. evaluate_entry_capacity and
--    create_online_paid_entry each have only their new signature, executable by service_role
--    alone
-- N10 a reused row keeps its name: a later submit_show_entries for the same exhibitor and dog,
--    naming another handler, returns the same waiting row with its original name
-- N11 the mixed submission enters C4 and waitlists C5; the C5 row has the typed name
-- N12 the C5 row's offered entry carries the typed name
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

CREATE FUNCTION pg_temp.expect_sqlstate(p_sql text, p_state text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN
      RAISE EXCEPTION 'FAIL %: SQLSTATE % (%), expected %', p_label, SQLSTATE, SQLERRM, p_state;
    END IF;
    RAISE NOTICE 'PASS % (%)', p_label, p_state;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL %: succeeded, expected SQLSTATE %', p_label, p_state;
END;
$f$;

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000002753' || p_suffix)::uuid
$f$;

-- The exhibitor's profile id (handle_new_user creates it, or the fixture below).
CREATE FUNCTION pg_temp.profile() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012')
$f$;

-- The exhibitor's waiting/offered row for a dog in a class.
CREATE FUNCTION pg_temp.wl(p_dog text, p_class text) RETURNS public.waitlist_entries
LANGUAGE sql STABLE AS $f$
  SELECT w.* FROM public.waitlist_entries w
   WHERE w.dog_id = pg_temp.id(p_dog) AND w.class_id = pg_temp.id(p_class)
     AND w.status IN ('waiting', 'offered')
   ORDER BY w.created_at DESC LIMIT 1
$f$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-2753 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Owner2753', 'myk9-2753-exhibitor@example.test'),
       (pg_temp.id('013'), 'Other', 'Exhibitor2753', 'myk9-2753-other@example.test');

-- People first, so handle_new_user adopts the row by email and creates the exhibitor profile.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'myk9-2753-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT pg_temp.id('101'), 'MYK9-2753 Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-2753 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'UKC', 'Nosework', 'UTC');

-- status_source = 'manual' so the auto-derivation trigger leaves the status alone.
INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('302'), pg_temp.id('201'), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('303'), pg_temp.id('201'), 'Exterior Novice A', 'Exterior', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('304'), pg_temp.id('201'), 'Buried Novice A', 'Buried', 'Novice', 'upcoming', 'manual', 30, 2, true),
  (pg_temp.id('305'), pg_temp.id('201'), 'Handler Discrimination Novice A', 'Handler Discrimination', 'Novice', 'upcoming', 'manual', 30, 1, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-2753 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-2753 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-2753 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('404'), 'MYK9-2753 Dog 4', 'Cuatro', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('409'), 'MYK9-2753 Dog 9', 'Nueve', 'Beagle', 'active', pg_temp.id('013'));
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('401'), 'UKC', 'UKC27530001', true),
       (pg_temp.id('402'), 'UKC', 'UKC27530002', true),
       (pg_temp.id('403'), 'UKC', 'UKC27530003', true),
       (pg_temp.id('404'), 'UKC', 'UKC27530004', true),
       (pg_temp.id('409'), 'UKC', 'UKC27530009', true);

-- Dog 409 fills every class.
INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, handler_id, entry_status,
                            payment_status, entry_fee)
SELECT pg_temp.id('5' || right(c, 2)), pg_temp.id('101'), pg_temp.id('201'), pg_temp.id(c),
       pg_temp.id('409'), pg_temp.id('013'), 'confirmed', 'pending', 30
FROM unnest(ARRAY['301', '302', '303', '304', '305']) AS c;

-- The exhibitor's enrollment, for submit_show_entries.
INSERT INTO public.enrollments (id, show_id, handler_id)
VALUES (pg_temp.id('801'), pg_temp.id('101'), pg_temp.id('011'));

DO $$
BEGIN
  IF pg_temp.profile() IS NULL THEN
    RAISE EXCEPTION 'FIXTURE the exhibitor profile is missing';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- N1-N4: add_to_waitlist as the exhibitor (the cart's checkoutWithWaitlist)
-- ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', pg_temp.id('012')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('012'), 'role', 'authenticated')::text, true);

SELECT public.add_to_waitlist(pg_temp.id('301'), pg_temp.profile(), pg_temp.id('401'),
                              NULL, 'online', '  Johnny Smith ');
SELECT pg_temp.expect_eq(
  (SELECT w.handler_name || ' / ' || COALESCE(w.handler_id::text, 'null') FROM pg_temp.wl('401', '301') w),
  'Johnny Smith / null', 'N1 the typed name is kept, trimmed, on the wait-list row');

SELECT public.add_to_waitlist(pg_temp.id('301'), pg_temp.profile(), pg_temp.id('401'),
                              NULL, 'online', 'Someone Else');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text || ' / ' || max(w.handler_name) FROM public.waitlist_entries w
    WHERE w.dog_id = pg_temp.id('401') AND w.class_id = pg_temp.id('301')),
  '1 / Johnny Smith', 'N2 a retry returns the row unchanged');

SELECT public.add_to_waitlist(pg_temp.id('302'), pg_temp.profile(), pg_temp.id('402'), pg_temp.id('011'));
SELECT pg_temp.expect_eq(
  (SELECT COALESCE(w.handler_name, 'null') || ' / ' || w.handler_id::text FROM pg_temp.wl('402', '302') w),
  'null / ' || pg_temp.id('011')::text, 'N3 owner handles: handler id kept, no name');

SELECT pg_temp.expect_sqlstate(
  format('SELECT public.add_to_waitlist(%L, %L, %L, NULL, %L, %L)',
         pg_temp.id('303'), pg_temp.profile(), pg_temp.id('403'), 'online', repeat('x', 201)),
  '23514', 'N4 a name over 200 characters is refused');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.waitlist_entries w WHERE w.dog_id = pg_temp.id('403')),
  '0', 'N4 the refused join wrote no row');

-- ---------------------------------------------------------------------------
-- N10-N11: submit_show_entries as the exhibitor (a non-card submission)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_before uuid := (pg_temp.wl('401', '301')).id;
  v_result jsonb;
BEGIN
  v_result := public.submit_show_entries(
    pg_temp.id('101'), pg_temp.id('801'),
    jsonb_build_array(jsonb_build_object(
      'dog_id', pg_temp.id('401'), 'class_id', pg_temp.id('301'),
      'handler_name', 'Different Person')),
    pg_temp.id('901'), 'check');
  PERFORM pg_temp.expect_eq(
    (v_result->'outcomes'->0->>'outcome') || ' / '
      || ((v_result->'outcomes'->0->>'waitlist_entry_id')::uuid = v_before)::text,
    'waitlisted / true', 'N10 the later submission reuses the waiting row');
END;
$$;
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text || ' / ' || max(w.handler_name) FROM public.waitlist_entries w
    WHERE w.dog_id = pg_temp.id('401') AND w.class_id = pg_temp.id('301')),
  '1 / Johnny Smith', 'N10 the reused row keeps its original name');

DO $$
DECLARE
  v_result jsonb;
BEGIN
  v_result := public.submit_show_entries(
    pg_temp.id('101'), pg_temp.id('801'),
    jsonb_build_array(
      jsonb_build_object('dog_id', pg_temp.id('404'), 'class_id', pg_temp.id('304'),
                         'handler_name', 'Mixed Typed'),
      jsonb_build_object('dog_id', pg_temp.id('404'), 'class_id', pg_temp.id('305'),
                         'handler_name', 'Mixed Typed')),
    pg_temp.id('902'), 'check');
  PERFORM pg_temp.expect_eq(
    (SELECT string_agg(o->>'class_id' || '=' || (o->>'outcome'), ', ' ORDER BY o->>'class_id')
       FROM jsonb_array_elements(v_result->'outcomes') o),
    pg_temp.id('304')::text || '=created, ' || pg_temp.id('305')::text || '=waitlisted',
    'N11 the mixed submission enters the open class and waitlists the full one');
END;
$$;
SELECT pg_temp.expect_eq(
  (SELECT w.handler_name FROM pg_temp.wl('404', '305') w),
  'Mixed Typed', 'N11 the waitlisted line''s typed name is on the wait-list row');

SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- N5: a paid cart line the full class turns away at payment
-- ---------------------------------------------------------------------------
SET LOCAL ROLE service_role;

INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, expires_at)
SELECT pg_temp.id('601'), ep.id, pg_temp.id('101'), 'active', now() + interval '30 minutes'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');

INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents, handler_id, handler_name)
VALUES (pg_temp.id('701'), pg_temp.id('601'), pg_temp.id('403'), pg_temp.id('303'), 3000, NULL, 'Jane Typed');

UPDATE public.entry_carts SET stripe_checkout_session_id = 'cs_test_2753_a'
 WHERE id = pg_temp.id('601');

SELECT public.begin_cart_fulfillment(pg_temp.id('601'), 'cs_test_2753_a', 'pi_test_2753_a',
  jsonb_build_object(pg_temp.id('701')::text, 3000));

SELECT pg_temp.expect_eq(
  (SELECT f.outcome FROM public.fulfill_cart_line('cs_test_2753_a', pg_temp.id('701')) f),
  'waitlisted', 'N5 the full class turns the paid line away to its wait list');
RESET ROLE;

SELECT pg_temp.expect_eq(
  (SELECT w.handler_name FROM public.waitlist_entries w
     JOIN public.cart_fulfillment_lines l ON l.waitlist_entry_id = w.id
    WHERE l.stripe_checkout_session_id = 'cs_test_2753_a'),
  'Jane Typed', 'N5 the paid line''s typed name is on the wait-list row');

-- ---------------------------------------------------------------------------
-- N6-N8: a spot opens and each row is offered
-- ---------------------------------------------------------------------------
UPDATE public.classes SET max_entries = 2
 WHERE id IN (pg_temp.id('301'), pg_temp.id('302'), pg_temp.id('303'), pg_temp.id('305'));

SET LOCAL ROLE service_role;
SELECT public.promote_waitlist_entry_internal((pg_temp.wl('401', '301')).id);
SELECT public.promote_waitlist_entry_internal((pg_temp.wl('402', '302')).id);
SELECT public.promote_waitlist_entry_internal((pg_temp.wl('403', '303')).id);
SELECT public.promote_waitlist_entry_internal((pg_temp.wl('404', '305')).id);
RESET ROLE;

SELECT pg_temp.expect_eq(
  (SELECT e.handler || ' / ' || COALESCE(e.handler_id::text, 'null') || ' / ' || e.entry_status
     FROM public.entries e
     JOIN public.waitlist_entries w ON w.promoted_entry_id = e.id
    WHERE w.dog_id = pg_temp.id('401') AND w.class_id = pg_temp.id('301')),
  'Johnny Smith / null / pending-payment', 'N6 the offered entry''s handler is the typed name');

SELECT pg_temp.expect_eq(
  (SELECT COALESCE(e.handler, 'null') || ' / ' || e.handler_id::text
     FROM public.entries e
     JOIN public.waitlist_entries w ON w.promoted_entry_id = e.id
    WHERE w.dog_id = pg_temp.id('402') AND w.class_id = pg_temp.id('302')),
  'null / ' || pg_temp.id('011')::text, 'N7 owner handles: handler_id kept, no name copied');

SELECT pg_temp.expect_eq(
  (SELECT e.handler
     FROM public.entries e
     JOIN public.waitlist_entries w ON w.promoted_entry_id = e.id
    WHERE w.dog_id = pg_temp.id('403') AND w.class_id = pg_temp.id('303')),
  'Jane Typed', 'N8 the paid-path row''s offered entry carries the typed name');

SELECT pg_temp.expect_eq(
  (SELECT e.handler
     FROM public.entries e
     JOIN public.waitlist_entries w ON w.promoted_entry_id = e.id
    WHERE w.dog_id = pg_temp.id('404') AND w.class_id = pg_temp.id('305')),
  'Mixed Typed', 'N12 the mixed submission''s offered entry carries the typed name');

-- ---------------------------------------------------------------------------
-- N9: wiring
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_add constant text := 'public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text)';
  v_eval constant text := 'public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean, text)';
  v_paid constant text := 'public.create_online_paid_entry(uuid, uuid, uuid, numeric, text, text, text, timestamptz, uuid, uuid, uuid, boolean, text)';
BEGIN
  IF to_regprocedure('public.add_to_waitlist(uuid, uuid, uuid, uuid, text)') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL N9 the 5-argument add_to_waitlist still exists';
  END IF;
  IF NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_add::regprocedure) THEN
    RAISE EXCEPTION 'FAIL N9 add_to_waitlist is not SECURITY DEFINER';
  END IF;
  IF has_function_privilege('anon', v_add, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', v_add, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_add, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL N9 add_to_waitlist grants are wrong';
  END IF;
  RAISE NOTICE 'PASS N9 add_to_waitlist(6 args) runs as definer, executable by authenticated, not anon';

  IF to_regprocedure('public.evaluate_entry_capacity(uuid, uuid, uuid, uuid, text, boolean)') IS NOT NULL
     OR to_regprocedure('public.create_online_paid_entry(uuid, uuid, uuid, numeric, text, text, text, timestamptz, uuid, uuid, uuid, boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL N9 an old evaluate_entry_capacity or create_online_paid_entry signature still exists';
  END IF;
  IF has_function_privilege('anon', v_eval, 'EXECUTE')
     OR has_function_privilege('authenticated', v_eval, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_eval, 'EXECUTE')
     OR has_function_privilege('anon', v_paid, 'EXECUTE')
     OR has_function_privilege('authenticated', v_paid, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_paid, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL N9 evaluate_entry_capacity or create_online_paid_entry grants are wrong';
  END IF;
  RAISE NOTICE 'PASS N9 evaluate_entry_capacity and create_online_paid_entry: new signatures, service_role only';
END;
$$;

ROLLBACK;
