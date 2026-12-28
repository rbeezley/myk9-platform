-- MYK9-3686 (migration 20261228052300): an ASCA dog may not hold a Level C class and a class of
-- another level in one trial.
--
-- One published ASCA show with two trials, plus a UKC show with the same class shapes.
--
-- A1 a Level C entry keeps out a class of another level (entry, wait-list row, cart line)
-- A2 it works the other way round: another level first, then Level C
-- A3 the base class of the same level, and another trial, are allowed
-- A4 two levels with no Level C are allowed, and so is any pair in a UKC trial
-- A5 two cart lines that conflict cannot both be added
-- A6 a withdrawn entry holds nothing; bringing it back is refused once something else is held
-- A7 a write on an entry already held is not re-judged; moving it onto a conflicting level is
-- A8 wiring: SECURITY DEFINER, not callable by clients, one trigger on each way in
-- A9 declined, expired, absent and pulled entries hold nothing; un-pulling is judged
-- B1 a saved cart line is refused at Pay once the dog holds a conflicting class
-- B2 while the card payment is open, the held spot keeps a conflicting entry out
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
  SELECT ('00000000-0000-0000-0000-000003686' || p_suffix)::uuid
$f$;

-- 'refused' when the rule stops the statement, 'ok' when it runs. Any other error fails the test.
CREATE FUNCTION pg_temp.try(p_sql text)
RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
  v_hint text;
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN check_violation THEN
  GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT;
  IF v_hint IS DISTINCT FROM 'asca_level_c' THEN
    RAISE;
  END IF;
  RETURN 'refused';
END;
$f$;

CREATE FUNCTION pg_temp.enter(p_entry text, p_dog text, p_class text)
RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.try(format(
    'INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, entry_status, entry_fee)
     SELECT %L, t.show_id, c.trial_id, c.id, %L, ''confirmed'', 30
       FROM public.classes c JOIN public.trials t ON t.id = c.trial_id WHERE c.id = %L',
    pg_temp.id(p_entry), pg_temp.id(p_dog), pg_temp.id(p_class)))
$f$;

CREATE FUNCTION pg_temp.cart_line(p_cart text, p_dog text, p_class text)
RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.try(format(
    'INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents)
     VALUES (%L, %L, %L, 3000)',
    pg_temp.id(p_cart), pg_temp.id(p_dog), pg_temp.id(p_class)))
$f$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3686 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Owner3686', 'myk9-3686-owner@example.test');

INSERT INTO auth.users (id, email)
VALUES (pg_temp.id('031'), 'myk9-3686-exhibitor@example.test');
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('031')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('031'));

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT pg_temp.id(v.id), v.name, v.org,
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 31)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES ('101', 'MYK9-3686 ASCA Show', 'ASCA'), ('102', 'MYK9-3686 UKC Show', 'UKC')) AS v(id, name, org);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
SELECT pg_temp.id(v.id), pg_temp.id(v.show), v.name, (now() AT TIME ZONE 'UTC')::date + 30,
       v.registry, v.type, 'UTC'
FROM (VALUES ('201', '101', 'ASCA Trial 1', 'ASCA', 'Scent Detection'),
             ('202', '101', 'ASCA Trial 2', 'ASCA', 'Scent Detection'),
             ('203', '102', 'UKC Trial', 'UKC', 'Nosework')) AS v(id, show, name, registry, type);

INSERT INTO public.classes (id, trial_id, name, element, level, section, status, status_source,
                            entry_fee, max_entries, allow_waitlist)
SELECT pg_temp.id(v.id), pg_temp.id(v.trial), v.element || ' ' || v.level || ' ' || v.id,
       v.element, v.level, v.section, 'upcoming', 'manual', 30, 50, true
FROM (VALUES ('301', '201', 'Container', 'Novice', 'C'),
             ('302', '201', 'Container', 'Novice', NULL),
             ('303', '201', 'Container', 'Open', NULL),
             ('304', '201', 'Interior', 'Advanced', NULL),
             ('305', '201', 'Interior', 'Open', 'C'),
             ('306', '202', 'Container', 'Open', NULL),
             ('307', '203', 'Container', 'Novice', 'C'),
             ('308', '203', 'Container', 'Superior', NULL)) AS v(id, trial, element, level, section);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT pg_temp.id(n::text), 'MYK9-3686 Dog ' || n, 'Dog' || n, 'Beagle', 'active', pg_temp.id('011')
FROM generate_series(401, 410) AS n;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT pg_temp.id(n::text), org, org || '3686' || n, org = 'ASCA'
FROM generate_series(401, 410) AS n, (VALUES ('ASCA'), ('UKC')) AS o(org);

INSERT INTO public.entry_carts (id, show_id, exhibitor_id, status)
SELECT pg_temp.id('501'), pg_temp.id('101'), p.id, 'active'
FROM public.exhibitor_profiles p WHERE p.auth_user_id = pg_temp.id('031');

-- ---------------------------------------------------------------------------
-- A1-A4
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_eq(pg_temp.enter('701', '401', '301'), 'ok', 'A1 Novice C entry');
SELECT pg_temp.expect_eq(pg_temp.enter('702', '401', '303'), 'refused', 'A1 Open after Novice C');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'INSERT INTO public.waitlist_entries (class_id, dog_id, position, joined_via) VALUES (%L, %L, 1, ''mail_in'')',
  pg_temp.id('304'), pg_temp.id('401'))), 'refused', 'A1 wait list for Advanced after Novice C');
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '401', '303'), 'refused', 'A1 cart line for Open after Novice C');

SELECT pg_temp.expect_eq(pg_temp.enter('703', '402', '303'), 'ok', 'A2 Open entry');
SELECT pg_temp.expect_eq(pg_temp.enter('704', '402', '301'), 'refused', 'A2 Novice C after Open');

SELECT pg_temp.expect_eq(pg_temp.enter('705', '401', '302'), 'ok', 'A3 base class of the same level');
SELECT pg_temp.expect_eq(pg_temp.enter('706', '401', '306'), 'ok', 'A3 another level in another trial');

SELECT pg_temp.expect_eq(pg_temp.enter('707', '402', '304'), 'ok', 'A4 Open and Advanced, no Level C');
SELECT pg_temp.expect_eq(pg_temp.enter('708', '403', '307'), 'ok', 'A4 UKC first');
SELECT pg_temp.expect_eq(pg_temp.enter('709', '403', '308'), 'ok', 'A4 UKC is not judged by the ASCA rule');

-- A5
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '404', '301'), 'ok', 'A5 Novice C cart line');
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '404', '303'), 'refused', 'A5 Open line beside it');
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '404', '302'), 'ok', 'A5 same-level line beside it');

-- A6
SELECT pg_temp.expect_eq(pg_temp.enter('710', '405', '303'), 'ok', 'A6 Open entry');
UPDATE public.entries SET entry_status = 'withdrawn' WHERE id = pg_temp.id('710');
SELECT pg_temp.expect_eq(pg_temp.enter('711', '405', '301'), 'ok', 'A6 Novice C after Open was withdrawn');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET entry_status = ''confirmed'' WHERE id = %L', pg_temp.id('710'))),
  'refused', 'A6 the withdrawn Open entry cannot come back');

-- A7
SELECT pg_temp.expect_eq(pg_temp.enter('712', '406', '301'), 'ok', 'A7 Novice C entry');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET entry_status = ''checked-in'' WHERE id = %L', pg_temp.id('712'))),
  'ok', 'A7 check-in of a held entry');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET class_id = %L WHERE id = %L', pg_temp.id('303'), pg_temp.id('712'))),
  'ok', 'A7 moving the only entry to Open');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET class_id = %L WHERE id = %L', pg_temp.id('305'), pg_temp.id('705'))),
  'refused', 'A7 moving a Novice entry onto Open C beside Novice C');

-- A9
SELECT pg_temp.expect_eq(pg_temp.enter('713', '407', '303'), 'ok', 'A9 Open entry');
UPDATE public.entries SET entry_status = 'not_accepted' WHERE id = pg_temp.id('713');
SELECT pg_temp.expect_eq(pg_temp.enter('714', '407', '304'), 'ok', 'A9 Advanced entry');
UPDATE public.entries SET entry_status = 'absent' WHERE id = pg_temp.id('714');
SELECT pg_temp.expect_eq(pg_temp.enter('715', '407', '302'), 'ok', 'A9 Novice entry');
UPDATE public.entries SET check_in_status = 'pulled' WHERE id = pg_temp.id('715');
SELECT pg_temp.expect_eq(pg_temp.enter('717', '407', '301'), 'ok', 'A9 Novice C once the rest have ended');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET entry_status = ''confirmed'' WHERE id = %L', pg_temp.id('714'))),
  'refused', 'A9 the absent Advanced entry cannot come back');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET entry_status = ''confirmed'' WHERE id = %L', pg_temp.id('713'))),
  'refused', 'A9 the declined Open entry cannot come back');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET check_in_status = ''no-status'' WHERE id = %L', pg_temp.id('715'))),
  'ok', 'A9 un-pulling the base class of the same level');

-- Different levels, so only the ended state can be what let Novice C in.
SELECT pg_temp.expect_eq(pg_temp.enter('720', '410', '303'), 'ok', 'A9 Open entry to pull');
UPDATE public.entries SET check_in_status = 'pulled' WHERE id = pg_temp.id('720');
SELECT pg_temp.expect_eq(pg_temp.enter('721', '410', '304'), 'ok', 'A9 Advanced entry to expire');
UPDATE public.entries SET entry_status = 'promotion-expired' WHERE id = pg_temp.id('721');
SELECT pg_temp.expect_eq(pg_temp.enter('722', '410', '301'), 'ok', 'A9 Novice C beside pulled and expired');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET check_in_status = ''no-status'' WHERE id = %L', pg_temp.id('720'))),
  'refused', 'A9 un-pulling another level');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET entry_status = ''confirmed'' WHERE id = %L', pg_temp.id('721'))),
  'refused', 'A9 the expired promotion cannot come back');

-- B1: the line goes in first, the desk enters another level, then the exhibitor presses Pay.
DELETE FROM public.entry_cart_items WHERE cart_id = pg_temp.id('501');
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '408', '301'), 'ok', 'B1 Novice C saved in a cart');
SELECT pg_temp.expect_eq(pg_temp.enter('718', '408', '303'), 'ok', 'B1 the desk enters Open');
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT public.claim_cart_checkout(pg_temp.id('501'), pg_temp.id('801'));
SELECT pg_temp.expect_eq(
  (SELECT string_agg(h.outcome || ':' || coalesce(h.denial_reason, '-'), ',')
     FROM public.entry_carts c,
          LATERAL public.hold_cart_spots(c.id, pg_temp.id('801'), now() + interval '31 minutes', c.updated_at) h
    WHERE c.id = pg_temp.id('501')),
  'refused:asca level c', 'B1 Pay refuses the saved line');

-- B2: a hold on 409's Novice C keeps the desk from adding Open while the card page is open.
DELETE FROM public.entry_cart_items WHERE cart_id = pg_temp.id('501');
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '409', '301'), 'ok', 'B2 Novice C cart line');
SELECT pg_temp.expect_eq(
  (SELECT string_agg(h.outcome, ',')
     FROM public.entry_carts c,
          LATERAL public.hold_cart_spots(c.id, pg_temp.id('801'), now() + interval '31 minutes', c.updated_at) h
    WHERE c.id = pg_temp.id('501')),
  'held', 'B2 the spot is held');
SELECT pg_temp.expect_eq(pg_temp.enter('719', '409', '303'), 'refused', 'B2 Open while the payment is open');

-- A8
SELECT pg_temp.expect_eq(
  (SELECT string_agg(p.prosecdef::text || ':' ||
            has_function_privilege('authenticated', p.oid, 'EXECUTE')::text, ',' ORDER BY p.proname)
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'private' AND p.proname IN ('asca_level_c_conflict', 'refuse_asca_level_c')),
  'true:false,true:false', 'A8 definer and not callable by clients');
SELECT pg_temp.expect_eq(
  (SELECT string_agg(DISTINCT c.relname, ',' ORDER BY c.relname)
     FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
    WHERE g.tgfoid = 'private.refuse_asca_level_c()'::regprocedure),
  'entries,entry_cart_items,entry_draw_requests,waitlist_entries', 'A8 every way in has the trigger');

ROLLBACK;
