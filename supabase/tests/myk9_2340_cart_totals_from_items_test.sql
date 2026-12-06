-- MYK9-2340 (migration 20261206221900): the database owns a cart's totals and
-- its version. docs/plan-cart-server-first.md, Part 1, testing items 1, 2 and
-- 4-8. Item 3 (two sessions inserting into one cart) needs two connections:
-- scripts/qa/cart-totals-concurrency.sh, run by run-behavioral-sql-tests.sh.
-- Item 9 is the rest of the suite (myk9_2455, myk9_964, myk9_981).
--
-- Four exhibitors, one show, classes C1-C4 (fees 30, 25, 25, 10 dollars):
--   cart 601 (active, no page)   the cart the exhibitor edits
--   cart 602 (active, page)      a priced cart with a Stripe page linked
--   cart 603 (fulfilling)        a paid cart the webhook is fulfilling
--
-- Properties asserted here:
--   T1  Insert, delete and a fee update each set subtotal_cents to the sum of
--       the rows, blank the fee and total, and move updated_at.
--   T2  A same-priced swap (delete one line, insert another at the same fee)
--       keeps the subtotal and still moves updated_at. With no page linked,
--       a change to handler_id, handler_name, jump_height, special_requests,
--       junior_fee_declared or entry_id moves updated_at; a column checkout
--       does not price (created_at) does not.
--   T4  As the authenticated owner: an UPDATE of the three totals succeeds and
--       keeps the derived values; a new cart's totals are 0 / blank / blank
--       whatever the insert said; the owner's own item insert still derives.
--   T5  As service_role: link_cart_checkout writes the priced fee and total
--       (heal_cart_fees: myk9_2455). A later line change on that cart severs
--       its page and blanks the priced totals, a fee edit included.
--   T6  A fulfilling cart's recorded totals do not move when its lines change
--       (an update, an insert and a delete).
--   T7  hold_cart_spots with the updated_at read before an item insert
--       answers cart_changed.
--   T8  Shape and grants: the new functions are SECURITY DEFINER (the guard
--       SECURITY INVOKER) with an empty search_path, and none is executable
--       by anon or authenticated (pg_proc.proacl).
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

-- A fixture id: 00000000-0000-0000-0000-000002340<suffix>.
CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000002340' || p_suffix)::uuid
$f$;

-- A cart's totals and page: "5500/-/- | -".
CREATE FUNCTION pg_temp.totals(p_cart uuid)
RETURNS text LANGUAGE sql AS $f$
  SELECT COALESCE(c.subtotal_cents::text, '-') || '/' || COALESCE(c.platform_fee_cents::text, '-')
         || '/' || COALESCE(c.total_cents::text, '-')
         || ' | ' || COALESCE(c.stripe_checkout_session_id, '-')
    FROM public.entry_carts c WHERE c.id = p_cart
$f$;

-- One transaction keeps now() fixed, so "updated_at moved" is tested by first
-- putting the stamp an hour back. The updated_at trigger is switched off for
-- that one write (DDL, rolled back with everything else). Run as postgres.
CREATE FUNCTION pg_temp.backdate(p_cart uuid)
RETURNS timestamptz LANGUAGE plpgsql AS $f$
DECLARE
  v_stamp timestamptz := now() - interval '1 hour';
BEGIN
  ALTER TABLE public.entry_carts DISABLE TRIGGER entry_carts_updated_at;
  UPDATE public.entry_carts SET updated_at = v_stamp WHERE id = p_cart;
  ALTER TABLE public.entry_carts ENABLE TRIGGER entry_carts_updated_at;
  RETURN v_stamp;
END;
$f$;

CREATE FUNCTION pg_temp.moved(p_cart uuid)
RETURNS text LANGUAGE sql AS $f$
  SELECT CASE WHEN c.updated_at = now() THEN 'moved' ELSE 'kept' END
    FROM public.entry_carts c WHERE c.id = p_cart
$f$;

-- ---------------------------------------------------------------------------
-- T8. Shape and grants
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'private.derive_cart_totals(uuid)',
    'private.entry_cart_items_derive_cart_totals()',
    'private.entry_carts_protect_totals()'
  ] LOOP
    PERFORM pg_temp.expect_eq(
      (SELECT CASE WHEN p.prosecdef THEN 'definer' ELSE 'invoker' END || ' '
              || array_to_string(p.proconfig, ',')
         FROM pg_proc p WHERE p.oid = v_fn::regprocedure),
      CASE WHEN v_fn = 'private.entry_carts_protect_totals()' THEN 'invoker' ELSE 'definer' END
        || ' search_path=""',
      'T8 ' || v_fn || ' security and search_path');
    PERFORM pg_temp.expect_eq(
      (SELECT COALESCE(string_agg(a.grantee::regrole::text, ',' ORDER BY a.grantee::regrole::text), '')
         FROM pg_proc p, aclexplode(p.proacl) a
        WHERE p.oid = v_fn::regprocedure
          AND a.privilege_type = 'EXECUTE'
          AND (a.grantee = 0 OR a.grantee::regrole::text IN ('anon', 'authenticated'))),
      '', 'T8 ' || v_fn || ' is not executable by PUBLIC, anon or authenticated');
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- Fixtures: exhibitors A-D, club, show 2340101,
-- classes C1-C4, dogs 2340401-2340404 (A owns 401-402, B 403, C 404).
-- ---------------------------------------------------------------------------
-- Four exhibitors (one active cart per exhibitor and show): A owns cart 601,
-- B cart 602, C cart 603, D inserts cart 604 in T4. People 0n1, auth 0n2.
INSERT INTO public.people (id, first_name, last_name, email)
SELECT pg_temp.id(n || '1'), 'MYK9-2340', 'Exhibitor ' || n, 'myk92340-exh' || n || '@example.test'
FROM unnest(ARRAY['01', '03', '05', '07']) AS n;

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.id(n || '2'), '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'myk92340-exh' || n || '@example.test', '', now(), now(),
       now(), '{}', '{}', false, false, false
FROM unnest(ARRAY['01', '03', '05', '07']) AS n;

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id(n || '1'), pg_temp.id(n || '2')
FROM unnest(ARRAY['01', '03', '05', '07']) AS n
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id(n || '2'));

-- Sign in as one fixture exhibitor (by auth id suffix) for the rest of the transaction.
CREATE FUNCTION pg_temp.sign_in(p_auth text)
RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', pg_temp.id(p_auth), 'role', 'authenticated')::text, true)
$f$;

INSERT INTO public.clubs (id, name) VALUES (pg_temp.id('091'), 'MYK9-2340 fixture club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, pre_entry_fee,
                          default_judge_day_capacity)
VALUES (pg_temp.id('101'), 'MYK9-2340 Show', 'AKC', current_date + 20, current_date + 21,
        pg_temp.id('091'), 'published', (current_date - 10)::timestamptz,
        (current_date + 10)::timestamptz, 30, 125);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-2340 Trial', current_date + 20, 'AKC', 'Scent Work');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.id('301'), pg_temp.id('201'), 'MYK9-2340 C1', 'Container', 'Novice', 'upcoming', 'manual', 30, NULL, false),
  (pg_temp.id('302'), pg_temp.id('201'), 'MYK9-2340 C2', 'Interior', 'Novice', 'upcoming', 'manual', 25, NULL, false),
  (pg_temp.id('303'), pg_temp.id('201'), 'MYK9-2340 C3', 'Exterior', 'Novice', 'upcoming', 'manual', 25, NULL, false),
  (pg_temp.id('304'), pg_temp.id('201'), 'MYK9-2340 C4', 'Buried', 'Novice', 'upcoming', 'manual', 10, NULL, false);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT pg_temp.id('4' || lpad(n::text, 2, '0')), 'MYK9-2340 Dog ' || n, 'D' || n, 'Beagle',
       'active', pg_temp.id(o)
FROM (VALUES (1, '011'), (2, '011'), (3, '031'), (4, '051')) AS d (n, o);
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'AKC', 'SR2340' || right(d.id::text, 3), true
FROM public.dogs d
WHERE d.id IN (SELECT pg_temp.id('4' || lpad(n::text, 2, '0')) FROM unnest(ARRAY[1, 2, 3, 4]) AS n);

-- An unpaid entry for dog 401 in C3, for the entry_id stamp in T2.
INSERT INTO public.entries (id, class_id, trial_id, show_id, dog_id, payment_status, entry_status)
VALUES (pg_temp.id('501'), pg_temp.id('303'), pg_temp.id('201'), pg_temp.id('101'), pg_temp.id('401'),
        'pending', 'submitted');

INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, expires_at)
SELECT c.id, ep.id, pg_temp.id('101'), 'active', now() + interval '30 minutes'
FROM (VALUES (pg_temp.id('601'), pg_temp.id('012')), (pg_temp.id('602'), pg_temp.id('032')),
             (pg_temp.id('603'), pg_temp.id('052'))) AS c (id, auth_id)
JOIN public.exhibitor_profiles ep ON ep.auth_user_id = c.auth_id;

-- ---------------------------------------------------------------------------
-- T1. Insert, delete and a fee update derive the subtotal and move the version
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM pg_temp.backdate(pg_temp.id('601'));
  INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents)
  VALUES
    (pg_temp.id('701'), pg_temp.id('601'), pg_temp.id('401'), pg_temp.id('301'), 3000),
    (pg_temp.id('702'), pg_temp.id('601'), pg_temp.id('401'), pg_temp.id('302'), 2500);
  PERFORM pg_temp.expect_eq(pg_temp.totals(pg_temp.id('601')), '5500/-/- | -',
    'T1 an insert of two lines sets the subtotal to their sum and blanks fee and total');
  PERFORM pg_temp.expect_eq(pg_temp.moved(pg_temp.id('601')), 'moved', 'T1 and moves updated_at');

  PERFORM pg_temp.backdate(pg_temp.id('601'));
  DELETE FROM public.entry_cart_items WHERE id = pg_temp.id('702');
  PERFORM pg_temp.expect_eq(pg_temp.totals(pg_temp.id('601')), '3000/-/- | -',
    'T1 a delete sets the subtotal to the remaining rows');
  PERFORM pg_temp.expect_eq(pg_temp.moved(pg_temp.id('601')), 'moved', 'T1 and moves updated_at');

  PERFORM pg_temp.backdate(pg_temp.id('601'));
  UPDATE public.entry_cart_items SET entry_fee_cents = 3500 WHERE id = pg_temp.id('701');
  PERFORM pg_temp.expect_eq(pg_temp.totals(pg_temp.id('601')), '3500/-/- | -',
    'T1 a fee update sets the subtotal to the new sum');
  PERFORM pg_temp.expect_eq(pg_temp.moved(pg_temp.id('601')), 'moved', 'T1 and moves updated_at');

  PERFORM pg_temp.backdate(pg_temp.id('601'));
  DELETE FROM public.entry_cart_items WHERE cart_id = pg_temp.id('601');
  PERFORM pg_temp.expect_eq(pg_temp.totals(pg_temp.id('601')), '0/-/- | -',
    'T1 clearing every line leaves a zero subtotal');
  PERFORM pg_temp.expect_eq(pg_temp.moved(pg_temp.id('601')), 'moved', 'T1 and moves updated_at');
END;
$$;

-- ---------------------------------------------------------------------------
-- T2. A same-priced swap, and the stamped fields, move the version
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_change text;
BEGIN
  INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents)
  VALUES (pg_temp.id('702'), pg_temp.id('601'), pg_temp.id('401'), pg_temp.id('302'), 2500);

  PERFORM pg_temp.backdate(pg_temp.id('601'));
  DELETE FROM public.entry_cart_items WHERE id = pg_temp.id('702');
  INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents)
  VALUES (pg_temp.id('703'), pg_temp.id('601'), pg_temp.id('401'), pg_temp.id('303'), 2500);
  PERFORM pg_temp.expect_eq(pg_temp.totals(pg_temp.id('601')), '2500/-/- | -',
    'T2 a same-priced swap keeps the subtotal');
  PERFORM pg_temp.expect_eq(pg_temp.moved(pg_temp.id('601')), 'moved',
    'T2 and still moves updated_at');

  FOREACH v_change IN ARRAY ARRAY[
    'handler_id = ' || quote_literal(pg_temp.id('011')),
    'handler_name = ''Pat Handler''',
    'jump_height = ''12''',
    'special_requests = ''Late arrival''',
    'junior_fee_declared = true',
    'entry_id = ' || quote_literal(pg_temp.id('501'))
  ] LOOP
    PERFORM pg_temp.backdate(pg_temp.id('601'));
    EXECUTE format('UPDATE public.entry_cart_items SET %s WHERE id = %L', v_change, pg_temp.id('703'));
    PERFORM pg_temp.expect_eq(pg_temp.moved(pg_temp.id('601')), 'moved',
      'T2 with no page linked, SET ' || v_change || ' moves updated_at');
  END LOOP;

  PERFORM pg_temp.backdate(pg_temp.id('601'));
  UPDATE public.entry_cart_items SET created_at = now() - interval '1 day' WHERE id = pg_temp.id('703');
  PERFORM pg_temp.expect_eq(pg_temp.moved(pg_temp.id('601')), 'kept',
    'T2 a column checkout does not price (created_at) leaves updated_at alone');
END;
$$;

-- ---------------------------------------------------------------------------
-- T4. The authenticated owner cannot write the totals
-- ---------------------------------------------------------------------------
SELECT pg_temp.sign_in('012');
SET LOCAL ROLE authenticated;

UPDATE public.entry_carts
   SET subtotal_cents = 1, platform_fee_cents = 1, total_cents = 1
 WHERE id = pg_temp.id('601');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entry_carts WHERE id = pg_temp.id('601')), '1',
  'T4 the owner can see the cart it is writing (RLS is not what refuses)');
SELECT pg_temp.expect_eq(pg_temp.totals(pg_temp.id('601')), '2500/-/- | -',
  'T4 an owner UPDATE of the totals succeeds and keeps the derived values');

-- The owner's own line insert still derives (the trigger runs as the definer).
INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('704'), pg_temp.id('601'), pg_temp.id('402'), pg_temp.id('304'), 1000);
SELECT pg_temp.expect_eq(pg_temp.totals(pg_temp.id('601')), '3500/-/- | -',
  'T4 the owner''s own item insert derives the subtotal');
RESET ROLE;

SELECT pg_temp.sign_in('072');
SET LOCAL ROLE authenticated;

INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, expires_at,
                                subtotal_cents, platform_fee_cents, total_cents)
SELECT pg_temp.id('604'), ep.id, pg_temp.id('101'), 'active', now() + interval '30 minutes',
       99999, 7000, 106999
FROM public.exhibitor_profiles ep
WHERE ep.auth_user_id = pg_temp.id('072');
SELECT pg_temp.expect_eq(pg_temp.totals(pg_temp.id('604')), '0/-/- | -',
  'T4 an owner INSERT of a cart gets 0 / blank / blank whatever it sent');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- T5. service_role still writes the priced totals; a later line change undoes them
-- ---------------------------------------------------------------------------
INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents)
VALUES
  (pg_temp.id('711'), pg_temp.id('602'), pg_temp.id('403'), pg_temp.id('301'), 3000),
  (pg_temp.id('712'), pg_temp.id('602'), pg_temp.id('403'), pg_temp.id('302'), 2500);

SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_read timestamptz := (SELECT c.updated_at FROM public.entry_carts c WHERE c.id = pg_temp.id('602'));
BEGIN
  PERFORM pg_temp.expect_eq(
    (SELECT c.outcome FROM public.claim_cart_checkout(pg_temp.id('602'), pg_temp.id('902')) c),
    'claimed', 'T5 checkout claims the cart');
  PERFORM pg_temp.expect_eq(
    public.link_cart_checkout(pg_temp.id('602'), pg_temp.id('902'), 'cs_test_2340_a',
                              now() + interval '30 minutes', v_read, 0, 5500, 385, 5885),
    'linked', 'T5 link_cart_checkout links the page');
  PERFORM pg_temp.expect_eq(pg_temp.totals(pg_temp.id('602')), '5500/385/5885 | cs_test_2340_a',
    'T5 and writes the priced fee and total');
  PERFORM public.end_cart_checkout(pg_temp.id('602'), pg_temp.id('902'));

  UPDATE public.entry_carts
     SET subtotal_cents = 5500, platform_fee_cents = 390, total_cents = 5890
   WHERE id = pg_temp.id('602');
  PERFORM pg_temp.expect_eq(pg_temp.totals(pg_temp.id('602')), '5500/390/5890 | cs_test_2340_a',
    'T5 a direct service_role write of the totals is kept');
  UPDATE public.entry_carts
     SET subtotal_cents = 5500, platform_fee_cents = 385, total_cents = 5885
   WHERE id = pg_temp.id('602');
END;
$$;
RESET ROLE;

-- A fee edit is not one of the old sever triggers' fields: the derive severs
-- the page itself, so the webhook refuses that page instead of comparing it
-- with totals that now match the edited rows.
SELECT pg_temp.sign_in('032');
SET LOCAL ROLE authenticated;
UPDATE public.entry_cart_items SET entry_fee_cents = 100 WHERE id = pg_temp.id('711');
RESET ROLE;
SELECT pg_temp.expect_eq(pg_temp.totals(pg_temp.id('602')), '2600/-/- | -',
  'T5 an owner fee edit on a priced cart severs its page and blanks the priced totals');

-- ---------------------------------------------------------------------------
-- T6. A fulfilling cart keeps what was charged
-- ---------------------------------------------------------------------------
INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('721'), pg_temp.id('603'), pg_temp.id('404'), pg_temp.id('301'), 3000);
SET LOCAL ROLE service_role;
UPDATE public.entry_carts
   SET status = 'fulfilling', subtotal_cents = 3000, platform_fee_cents = 240, total_cents = 3240,
       stripe_checkout_session_id = 'cs_test_2340_paid'
 WHERE id = pg_temp.id('603');
RESET ROLE;
-- The existing sever triggers still clear the page on any line change (that
-- predates MYK9-2340); what must not move is the money recorded for the payment.
DO $$
BEGIN
  UPDATE public.entry_cart_items
     SET handler_name = 'Fulfilled', entry_fee_cents = 2900
   WHERE id = pg_temp.id('721');
  INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents)
  VALUES (pg_temp.id('722'), pg_temp.id('603'), pg_temp.id('404'), pg_temp.id('302'), 2500);
  DELETE FROM public.entry_cart_items WHERE id = pg_temp.id('722');
  PERFORM pg_temp.expect_eq(
    (SELECT c.subtotal_cents || '/' || c.platform_fee_cents || '/' || c.total_cents || ' ' || c.status
       FROM public.entry_carts c WHERE c.id = pg_temp.id('603')),
    '3000/240/3240 fulfilling',
    'T6 a fulfilling cart''s recorded totals do not move when its lines change');
END;
$$;

-- ---------------------------------------------------------------------------
-- T7. hold_cart_spots notices a line added after the read
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_read timestamptz := pg_temp.backdate(pg_temp.id('601'));
BEGIN
  INSERT INTO public.entry_cart_items (id, cart_id, dog_id, class_id, entry_fee_cents)
  VALUES (pg_temp.id('705'), pg_temp.id('601'), pg_temp.id('402'), pg_temp.id('301'), 3000);
  SET LOCAL ROLE service_role;
  PERFORM pg_temp.expect_eq(
    (SELECT c.outcome FROM public.claim_cart_checkout(pg_temp.id('601'), pg_temp.id('903')) c),
    'claimed', 'T7 checkout claims the cart');
  PERFORM pg_temp.expect_eq(
    (SELECT string_agg(h.outcome, ',')
       FROM public.hold_cart_spots(pg_temp.id('601'), pg_temp.id('903'),
                                   now() + interval '30 minutes', v_read) h),
    'cart_changed', 'T7 a hold on the stamp read before an item insert answers cart_changed');
  RESET ROLE;
END;
$$;

ROLLBACK;
