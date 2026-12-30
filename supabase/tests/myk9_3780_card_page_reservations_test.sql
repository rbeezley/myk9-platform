-- MYK9-3780 (migration 20261230023300): what each open Stripe page will collect is reserved, so
-- two pages never both hold the same entry form balance.
--
-- Forms of three $30 classes: A has $60 recorded at the desk ($30 due), B owes all $90.
-- M is B's third class moved up; W is a class with no form (an unpaid wait-list offer).
--   A. the last $30 is held by one page, for the same class or another; asking for more than
--      the form owes is over_due whatever is open.
--   B. a page counts until its payment is recorded or the function frees it, however old it is;
--      an untied reservation lapses after two minutes.
--   C. a form that owes for every class takes a page per class; the oldest page is named first.
--   D. a class stamped paid before its order exists is counted once, and is never sold again.
--   E. a moved class and its original are one class; a class with no form is held too.
--   F. a reused page replaces its own reservation.
--   G. service role only.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Two requests at the same moment need two sessions: the advisory locks were proven by hand
-- (PR for MYK9-3780), as psql runs this file in one.

BEGIN;

CREATE FUNCTION pg_temp.id(p text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-000003780' || p)::uuid $$;
CREATE FUNCTION pg_temp.expect_eq(p_label text, p_actual text, p_expected text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, p_actual, p_expected;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END $$;

INSERT INTO public.clubs (id, name) VALUES (pg_temp.id('001'), 'MYK9-3780 Club');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id)
VALUES (pg_temp.id('011'), 'MYK9-3780 Show', 'AKC', current_date, current_date + 1, pg_temp.id('001'));
INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('021'), pg_temp.id('011'), 'MYK9-3780 Trial', current_date, 'AKC', 'Scent Work',
        'America/Chicago');
INSERT INTO public.people (id, first_name, last_name)
VALUES (pg_temp.id('b0a'), 'Payer', 'A'), (pg_temp.id('b0b'), 'Payer', 'B');
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, payment_method)
SELECT pg_temp.id('f0' || f), pg_temp.id('011'), pg_temp.id('b0' || f), 'pending', 'check'
  FROM unnest(ARRAY['a', 'b']) f;
-- Class <n> of form <f> is ...e<f><n>.
INSERT INTO public.entries (id, show_id, trial_id, registration_id, entry_status, payment_status,
                            payment_method, entry_fee)
SELECT pg_temp.id('e' || f || n), pg_temp.id('011'), pg_temp.id('021'), pg_temp.id('f0' || f),
       'submitted', 'pending', 'check', 30
  FROM unnest(ARRAY['a', 'b']) f, generate_series(1, 3) n;
INSERT INTO public.entries (id, show_id, trial_id, registration_id, entry_status, payment_status,
                            payment_method, entry_fee, moved_from_entry_id)
VALUES (pg_temp.id('eb9'), pg_temp.id('011'), pg_temp.id('021'), pg_temp.id('f0b'), 'submitted',
        'pending', 'check', 0, pg_temp.id('eb3'));
INSERT INTO public.entries (id, show_id, trial_id, entry_status, payment_status, entry_fee)
VALUES (pg_temp.id('e01'), pg_temp.id('011'), pg_temp.id('021'), 'pending-payment', 'pending', 30);
UPDATE public.enrollments SET paid_amount = 60 WHERE id = pg_temp.id('f0a');

SELECT pg_temp.expect_eq('fixture: A owes $30, B owes $90, W has no form',
  private.enrollment_due_cents(pg_temp.id('f0a')) || ' ' || private.enrollment_due_cents(pg_temp.id('f0b'))
    || ' ' || (SELECT registration_id IS NULL FROM public.entries WHERE id = pg_temp.id('e01')),
  '3000 9000 true');

-- Page <p> asks for classes at $30 each: "reserved", "conflict cs_1", ...
CREATE FUNCTION pg_temp.ask(p_page text, p_classes text[], p_session text DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws(' ', r ->> 'outcome', r ->> 'session_id') FROM public.reserve_card_page(
    pg_temp.id(p_page),
    (SELECT jsonb_agg(jsonb_build_object('entry_id', pg_temp.id(c), 'amount_cents', 3000))
       FROM unnest(p_classes) c), p_session) r $$;
-- What the function does once Stripe answered with the page's id.
CREATE FUNCTION pg_temp.tie(p_page text, p_session text) RETURNS void LANGUAGE sql AS $$
  UPDATE public.card_page_reservations SET stripe_checkout_session_id = p_session
   WHERE page_id = pg_temp.id(p_page) $$;

-- A.
SELECT pg_temp.expect_eq('A1 more than the form owes', pg_temp.ask('901', ARRAY['ea1', 'ea2']), 'over_due');
SELECT pg_temp.expect_eq('A2 a link takes the last $30', pg_temp.ask('901', ARRAY['ea1']), 'reserved');
SELECT pg_temp.expect_eq('A3 a second page while the first is being opened',
  pg_temp.ask('902', ARRAY['ea2']), 'opening');
SELECT pg_temp.tie('901', 'cs_1');
SELECT pg_temp.expect_eq('A4 another class on the form', pg_temp.ask('902', ARRAY['ea2']), 'conflict cs_1');
SELECT pg_temp.expect_eq('A5 the same class', pg_temp.ask('902', ARRAY['ea1']), 'conflict cs_1');
SELECT pg_temp.expect_eq('A6 a refused page holds nothing',
  (SELECT count(*)::text FROM public.card_page_reservations WHERE page_id = pg_temp.id('902')), '0');

-- B.
UPDATE public.card_page_reservations SET reserved_at = now() - interval '30 days';
SELECT pg_temp.expect_eq('B1 an old page still counts until Stripe is asked',
  pg_temp.ask('902', ARRAY['ea2']), 'conflict cs_1');
DELETE FROM public.card_page_reservations WHERE stripe_checkout_session_id = 'cs_1';
SELECT pg_temp.expect_eq('B2 freed, the next page opens', pg_temp.ask('902', ARRAY['ea2']), 'reserved');
UPDATE public.card_page_reservations SET reserved_at = now() - interval '3 minutes';
SELECT pg_temp.expect_eq('B3 an untied reservation lapses', pg_temp.ask('903', ARRAY['ea3']), 'reserved');
SELECT pg_temp.expect_eq('B4 and can no longer be tied',
  (SELECT count(*)::text FROM public.card_page_reservations WHERE page_id = pg_temp.id('902')), '0');
SELECT pg_temp.tie('903', 'cs_3');
INSERT INTO public.refund_requests (kind, stripe_checkout_session_id, stripe_payment_intent_id,
                                    amount_cents, reason)
VALUES ('abandoned_cart', 'cs_3', 'pi_3', 3000, 'cart_abandoned');
SELECT pg_temp.expect_eq('B5 a payment waiting for refund approval holds nothing',
  pg_temp.ask('904', ARRAY['ea3']), 'reserved');

-- C.
SELECT pg_temp.expect_eq('C1 one page per class',
  pg_temp.ask('911', ARRAY['eb1']) || ' ' || pg_temp.ask('912', ARRAY['eb2']) || ' '
    || pg_temp.ask('913', ARRAY['eb3']), 'reserved reserved reserved');
SELECT pg_temp.tie('911', 'cs_11'), pg_temp.tie('912', 'cs_12'), pg_temp.tie('913', 'cs_13');
UPDATE public.card_page_reservations SET reserved_at = now() - interval '1 hour'
 WHERE stripe_checkout_session_id = 'cs_12';
UPDATE public.enrollments SET paid_amount = 60 WHERE id = pg_temp.id('f0b');
SELECT pg_temp.expect_eq('C2 the same class is named before an older page',
  pg_temp.ask('914', ARRAY['eb1']), 'conflict cs_11');
DELETE FROM public.card_page_reservations WHERE stripe_checkout_session_id = 'cs_11';
SELECT pg_temp.expect_eq('C3 then the oldest', pg_temp.ask('914', ARRAY['eb1']), 'conflict cs_12');

-- D. cs_12 is paid: its class is stamped, then its order is written.
SET LOCAL ROLE service_role;
UPDATE public.entries SET payment_status = 'paid', payment_method = 'online',
       stripe_payment_intent_id = 'pi_12' WHERE id = pg_temp.id('eb2');
RESET ROLE;
UPDATE public.enrollments SET paid_amount = 0 WHERE id = pg_temp.id('f0b');
SELECT pg_temp.expect_eq('D0 the paid class, while its form still owes for others',
  pg_temp.ask('915', ARRAY['eb2']), 'not_due');
SELECT pg_temp.expect_eq('D1 stamped, no order: $60 left, $30 of it held',
  pg_temp.ask('914', ARRAY['eb1']), 'reserved');
DELETE FROM public.card_page_reservations WHERE page_id = pg_temp.id('914');
UPDATE public.enrollments SET paid_amount = 30 WHERE id = pg_temp.id('f0b');
SELECT pg_temp.expect_eq('D2 stamped, no order: $30 left, all held by cs_13',
  pg_temp.ask('914', ARRAY['eb1']), 'conflict cs_13');
INSERT INTO public.stripe_orders (stripe_checkout_session_id, stripe_payment_intent_id, amount_cents,
                                  status, order_type)
VALUES ('cs_13', 'pi_13', 3000, 'succeeded', 'entry_payment');
SELECT pg_temp.expect_eq('D3 a recorded order ends its page', pg_temp.ask('914', ARRAY['eb1']), 'reserved');

-- E.
DELETE FROM public.card_page_reservations;
UPDATE public.enrollments SET paid_amount = 0 WHERE id = pg_temp.id('f0b');
SELECT pg_temp.expect_eq('E1 a moved class', pg_temp.ask('921', ARRAY['eb9'], 'cs_21'), 'reserved');
SELECT pg_temp.expect_eq('E2 its original is the same class',
  pg_temp.ask('922', ARRAY['eb3']), 'conflict cs_21');
SELECT pg_temp.expect_eq('E3 a class with no form', pg_temp.ask('931', ARRAY['e01'], 'cs_31'), 'reserved');
SELECT pg_temp.expect_eq('E4 is held as well', pg_temp.ask('932', ARRAY['e01']), 'conflict cs_31');

SELECT pg_temp.expect_eq('E5 the answer counts classes: three entries, two of them one class',
  (public.reserve_card_page(pg_temp.id('941'), jsonb_build_array(
     jsonb_build_object('entry_id', pg_temp.id('eb1'), 'amount_cents', 3000),
     jsonb_build_object('entry_id', pg_temp.id('eb3'), 'amount_cents', 1500),
     jsonb_build_object('entry_id', pg_temp.id('eb9'), 'amount_cents', 1500)), 'cs_21') ->> 'classes'), '2');

-- F.
SELECT pg_temp.expect_eq('F1 a reused page does not conflict with itself',
  pg_temp.ask('933', ARRAY['e01'], 'cs_31'), 'reserved');
SELECT pg_temp.expect_eq('F2 and holds its money once',
  (SELECT count(*) || ' ' || sum(amount_cents) FROM public.card_page_reservations
    WHERE stripe_checkout_session_id = 'cs_31'), '1 3000');

-- G.
DO $$
DECLARE v_fn text := 'public.reserve_card_page(uuid, jsonb, text)';
BEGIN
  PERFORM pg_temp.expect_eq('G1 the function is service role only',
    has_function_privilege('anon', v_fn, 'EXECUTE') || ' '
      || has_function_privilege('authenticated', v_fn, 'EXECUTE') || ' '
      || has_function_privilege('service_role', v_fn, 'EXECUTE'), 'false false true');
  PERFORM pg_temp.expect_eq('G2 so is the table',
    has_table_privilege('anon', 'public.card_page_reservations', 'SELECT,INSERT,UPDATE,DELETE') || ' '
      || has_table_privilege('authenticated', 'public.card_page_reservations', 'SELECT,INSERT,UPDATE,DELETE')
      || ' ' || has_table_privilege('service_role', 'public.card_page_reservations', 'DELETE'),
    'false false true');
  BEGIN
    PERFORM pg_temp.ask('999', ARRAY['ea1', '999']);
    RAISE EXCEPTION 'FAIL G3: an unknown entry was reserved';
  EXCEPTION WHEN no_data_found THEN
    RAISE NOTICE 'PASS G3 an unknown entry is an error, not "nothing held"';
  END;
END $$;

ROLLBACK;
