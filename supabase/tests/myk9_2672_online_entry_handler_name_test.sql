-- MYK9-2672 (migration 20261203194700): an online entry keeps the handler's NAME.
--
-- One paid cart, three lines in three classes, worked by fulfill_cart_line:
--   I1 typed name   handler_id NULL, handler_name 'Johnny Smith'  -> entries.handler 'Johnny Smith', handler_id NULL
--   I2 owner handles handler_id = owner, handler_name = owner name -> entries.handler = owner name, handler_id owner
--   I3 old cart     handler_id = owner, handler_name NULL          -> entries.handler = owner name from the person row
--   I4 blank name   handler_id = owner, handler_name '   '          -> entries.handler = owner name from the person row
--
-- H1 the typed name reaches the entry and stays distinct from the owner
-- H2 owner handles writes the owner's name
-- H3 a line with no name falls back to the person handler_id names
-- H4 begin_cart_fulfillment snapshots handler_name onto the line
-- H5 cart_fulfillment_lines.handler_name is not readable by anon or authenticated
-- H6 a whitespace-only handler_name falls back to the person's name
-- H7 a replayed line (outcome recorded) does not write the handler again
-- H8 the snapshot's handler_name never changes (cart_fulfillment_lines_immutable)
-- H9 promote_waitlist_entry_internal gives the offered entry the handler person's name
-- H9b a typed waitlist name (no person id) becomes the offered entry's handler
-- H10 add_to_waitlist stores the typed name
-- H11 a waitlisted paid-path line stores the name on its wait-list row
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.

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
  SELECT ('00000000-0000-0000-0000-000002672' || p_suffix)::uuid
$f$;

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Test', 'Exhibitor2672', 'myk9-2672-exh@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'myk9-2672-exh@example.test', '', now(), now(), now(),
        '{}', '{}', false, false, false);

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

INSERT INTO public.clubs (id, name) VALUES (pg_temp.id('021'), 'MYK9-2672 fixture club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, pre_entry_fee,
                          default_judge_day_capacity, online_entries_enabled)
VALUES (pg_temp.id('101'), 'MYK9-2672 Show', 'AKC', current_date + 20, current_date + 21,
        pg_temp.id('021'), 'published', (current_date - 10)::timestamptz,
        (current_date + 10)::timestamptz, 30, 125, true);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-2672 Trial', current_date + 20, 'AKC', 'Scent Work');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.id('301'), pg_temp.id('201'), 'MYK9-2672 C1', 'Container', 'Novice', 'upcoming', 'manual', 30, NULL, false),
  (pg_temp.id('302'), pg_temp.id('201'), 'MYK9-2672 C2', 'Interior', 'Novice', 'upcoming', 'manual', 30, NULL, false),
  (pg_temp.id('303'), pg_temp.id('201'), 'MYK9-2672 C3', 'Exterior', 'Novice', 'upcoming', 'manual', 30, NULL, false),
  (pg_temp.id('304'), pg_temp.id('201'), 'MYK9-2672 C4', 'Buried', 'Novice', 'upcoming', 'manual', 30, NULL, false),
  (pg_temp.id('305'), pg_temp.id('201'), 'MYK9-2672 C5', 'Container', 'Advanced', 'upcoming', 'manual', 30, NULL, true),
  (pg_temp.id('306'), pg_temp.id('201'), 'MYK9-2672 C6 full', 'Interior', 'Advanced', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('307'), pg_temp.id('201'), 'MYK9-2672 C7 full', 'Exterior', 'Advanced', 'upcoming', 'manual', 30, 1, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT pg_temp.id('4' || lpad(n::text, 2, '0')), 'MYK9-2672 Dog ' || n, 'D' || n, 'Beagle',
       'active', pg_temp.id('011')
FROM unnest(ARRAY[1, 2, 3, 4, 5, 6, 7, 8, 9]) AS n;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'AKC', 'SR2672' || right(d.id::text, 3), true
FROM public.dogs d
WHERE d.id IN (SELECT pg_temp.id('4' || lpad(n::text, 2, '0')) FROM unnest(ARRAY[1, 2, 3, 4, 5, 6, 7, 8, 9]) AS n);

SET LOCAL ROLE service_role;
-- Dog 407 fills C6 and C7 (one spot each), so a second dog there is waitlisted.
INSERT INTO public.entries (id, class_id, trial_id, show_id, dog_id, payment_status, entry_status)
VALUES
  (pg_temp.id('506'), pg_temp.id('306'), pg_temp.id('201'), pg_temp.id('101'), pg_temp.id('407'), 'pending', 'submitted'),
  (pg_temp.id('507'), pg_temp.id('307'), pg_temp.id('201'), pg_temp.id('101'), pg_temp.id('407'), 'pending', 'submitted');

INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, expires_at)
SELECT pg_temp.id('601'), ep.id, pg_temp.id('101'), 'active', now() + interval '30 minutes'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');

INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents, handler_id, handler_name, created_at)
VALUES
  (pg_temp.id('701'), pg_temp.id('601'), pg_temp.id('401'), pg_temp.id('301'), 3000, NULL, 'Johnny Smith', now() - interval '3 minutes'),
  (pg_temp.id('702'), pg_temp.id('601'), pg_temp.id('402'), pg_temp.id('302'), 3000, pg_temp.id('011'), 'Test Exhibitor2672', now() - interval '2 minutes'),
  (pg_temp.id('703'), pg_temp.id('601'), pg_temp.id('403'), pg_temp.id('303'), 3000, pg_temp.id('011'), NULL, now() - interval '1 minute'),
  (pg_temp.id('704'), pg_temp.id('601'), pg_temp.id('404'), pg_temp.id('304'), 3000, pg_temp.id('011'), '   ', now()),
  (pg_temp.id('705'), pg_temp.id('601'), pg_temp.id('409'), pg_temp.id('307'), 3000, NULL, 'Jane Typed', now() + interval '1 second');

UPDATE public.entry_carts SET stripe_checkout_session_id = 'cs_test_2672_a'
 WHERE id = pg_temp.id('601');

SELECT public.begin_cart_fulfillment(pg_temp.id('601'), 'cs_test_2672_a', 'pi_test_2672_a',
  jsonb_build_object(pg_temp.id('701')::text, 3000, pg_temp.id('702')::text, 3000,
                     pg_temp.id('703')::text, 3000, pg_temp.id('704')::text, 3000, pg_temp.id('705')::text, 3000));

SELECT pg_temp.expect_eq(
  (SELECT string_agg(COALESCE(quote_literal(l.handler_name), '-'), ' | ' ORDER BY l.line_no)
     FROM public.cart_fulfillment_lines l WHERE l.stripe_checkout_session_id = 'cs_test_2672_a'),
  $$'Johnny Smith' | 'Test Exhibitor2672' | - | '   ' | 'Jane Typed'$$, 'H4 begin_cart_fulfillment snapshots handler_name per line');

-- H8: the snapshot's handler_name is immutable. Checked BEFORE any line is worked, so the
-- resolved-line guard cannot be what refuses it: only the snapshot comparison can.
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.cart_fulfillment_lines SET handler_name = 'Someone Else'
             WHERE stripe_checkout_session_id = 'cs_test_2672_a' AND cart_item_id = %L$q$, pg_temp.id('701')),
  '42501', 'H8 the snapshot handler_name never changes');

SELECT public.fulfill_cart_line('cs_test_2672_a', pg_temp.id('701'));
SELECT public.fulfill_cart_line('cs_test_2672_a', pg_temp.id('702'));
SELECT public.fulfill_cart_line('cs_test_2672_a', pg_temp.id('703'));
SELECT public.fulfill_cart_line('cs_test_2672_a', pg_temp.id('704'));
SELECT public.fulfill_cart_line('cs_test_2672_a', pg_temp.id('705'));
RESET ROLE;

SELECT pg_temp.expect_eq(
  (SELECT e.handler || ' / ' || COALESCE(e.handler_id::text, 'null')
     FROM public.entries e WHERE e.dog_id = pg_temp.id('401')),
  'Johnny Smith / null', 'H1 the typed name is the entry handler and handler_id stays NULL');
SELECT pg_temp.expect_eq(
  (SELECT e.handler || ' / ' || e.handler_id::text
     FROM public.entries e WHERE e.dog_id = pg_temp.id('402')),
  'Test Exhibitor2672 / ' || pg_temp.id('011')::text, 'H2 owner handles: the owner name and id');
SELECT pg_temp.expect_eq(
  (SELECT e.handler FROM public.entries e WHERE e.dog_id = pg_temp.id('403')),
  'Test Exhibitor2672', 'H3 a line with no name falls back to the person the id names');

SELECT pg_temp.expect_eq(
  (SELECT e.handler FROM public.entries e WHERE e.dog_id = pg_temp.id('404')),
  'Test Exhibitor2672', 'H6 a whitespace-only handler_name falls back to the person''s name');

-- H7: the secretary corrects the handler, then Stripe redelivers. The line has a
-- recorded outcome, so the replay returns it and writes nothing.
UPDATE public.entries SET handler = 'Corrected By Secretary' WHERE dog_id = pg_temp.id('401');
SET LOCAL ROLE service_role;
SELECT public.fulfill_cart_line('cs_test_2672_a', pg_temp.id('701'));
SELECT public.fulfill_cart_line('cs_test_2672_a', pg_temp.id('704'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT e.handler FROM public.entries e WHERE e.dog_id = pg_temp.id('401')),
  'Corrected By Secretary', 'H7 a replayed line does not write the handler again');

-- H9: a waitlist row for the owner becomes an offered entry with the owner's name.
SET LOCAL ROLE service_role;
INSERT INTO public.waitlist_entries (
  id, class_id, exhibitor_id, dog_id, handler_id, position, status, joined_via
)
SELECT pg_temp.id('801'), pg_temp.id('305'), ep.id, pg_temp.id('405'), pg_temp.id('011'), 1,
       'waiting', 'online'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
SELECT public.promote_waitlist_entry_internal(pg_temp.id('801'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT e.handler || ' / ' || e.handler_id::text || ' / ' || e.entry_status
     FROM public.entries e WHERE e.dog_id = pg_temp.id('405')),
  'Test Exhibitor2672 / ' || pg_temp.id('011')::text || ' / pending-payment',
  'H9 an offered waitlist entry carries the handler person''s name');

-- H9b: a TYPED name with no person id survives the wait list into the offered entry.
SET LOCAL ROLE service_role;
INSERT INTO public.waitlist_entries (
  id, class_id, exhibitor_id, dog_id, handler_id, handler_name, position, status, joined_via
)
SELECT pg_temp.id('802'), pg_temp.id('305'), ep.id, pg_temp.id('406'), NULL, 'Johnny Smith', 2,
       'waiting', 'online'
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
SELECT public.promote_waitlist_entry_internal(pg_temp.id('802'));
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT e.handler || ' / ' || COALESCE(e.handler_id::text, 'null')
     FROM public.entries e WHERE e.dog_id = pg_temp.id('406')),
  'Johnny Smith / null', 'H9b a typed waitlist name becomes the offered entry''s handler');

-- H10: add_to_waitlist (as the exhibitor, class C6 is full) stores the typed name.
SELECT pg_temp.expect_eq(
  (to_regprocedure('public.add_to_waitlist(uuid, uuid, uuid, uuid, text)') IS NULL)::text,
  'true', 'H10 the five-argument add_to_waitlist signature is gone (the default covers its callers)');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002672012', true);
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000002672012","role":"authenticated","app_metadata":{}}', true);
SET LOCAL ROLE authenticated;
SELECT public.add_to_waitlist(pg_temp.id('306'), ep.id, pg_temp.id('408'), NULL, 'online', 'Sam Typed')
FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT w.handler_name || ' / ' || COALESCE(w.handler_id::text, 'null')
     FROM public.waitlist_entries w WHERE w.class_id = pg_temp.id('306') AND w.dog_id = pg_temp.id('408')),
  'Sam Typed / null', 'H10 add_to_waitlist stores the typed name');

-- H11: the paid path. Line 705 hit a full class, was waitlisted, and its row carries the name.
SELECT pg_temp.expect_eq(
  (SELECT l.outcome FROM public.cart_fulfillment_lines l
    WHERE l.stripe_checkout_session_id = 'cs_test_2672_a' AND l.cart_item_id = pg_temp.id('705')),
  'waitlisted', 'H11 the full-class line is waitlisted');
SELECT pg_temp.expect_eq(
  (SELECT w.handler_name FROM public.waitlist_entries w
    WHERE w.class_id = pg_temp.id('307') AND w.dog_id = pg_temp.id('409')),
  'Jane Typed', 'H11 the paid-path waitlisted line stores the name on its wait-list row');

SELECT pg_temp.expect_eq(
  (has_column_privilege('anon', 'public.cart_fulfillment_lines', 'handler_name', 'SELECT')
   OR has_column_privilege('authenticated', 'public.cart_fulfillment_lines', 'handler_name', 'SELECT'))::text,
  'false', 'H5 cart_fulfillment_lines.handler_name is service_role only');

ROLLBACK;
