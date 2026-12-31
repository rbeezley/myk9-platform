-- MYK9-3826 (migration 20261230214700): UKC Nosework class restrictions (Ch. 1 §13).
--
-- Every way in shares the MYK9-3686 triggers, whose wiring that test asserts. This one covers the
-- UKC pairs, the upsert and move-back paths, and Pay. All fixtures roll back.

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
  SELECT ('00000000-0000-0000-0000-000003826' || p_suffix)::uuid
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
  IF v_hint IS DISTINCT FROM 'ukc_class_mix' THEN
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
VALUES (pg_temp.id('021'), 'MYK9-3826 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Owner3826', 'myk9-3826-owner@example.test');

INSERT INTO auth.users (id, email)
VALUES (pg_temp.id('031'), 'myk9-3826-exhibitor@example.test');
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('031')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('031'));

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity)
SELECT pg_temp.id('101'), 'MYK9-3826 UKC Show', 'UKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 31)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 10)::timestamp AT TIME ZONE 'UTC', (today + 10)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor;

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
SELECT pg_temp.id(v.id), pg_temp.id('101'), v.name, (now() AT TIME ZONE 'UTC')::date + 30,
       'UKC', 'Nosework', 'UTC'
FROM (VALUES ('201', 'UKC Trial 1'), ('202', 'UKC Trial 2')) AS v(id, name);

INSERT INTO public.classes (id, trial_id, name, element, level, section, status, status_source,
                            entry_fee, max_entries, allow_waitlist)
SELECT pg_temp.id(v.id), pg_temp.id(v.trial), v.element || ' ' || v.level || ' ' || v.section || ' ' || v.id,
       v.element, v.level, v.section, 'upcoming', 'manual', 30, 50, true
FROM (VALUES ('301', '201', 'Container', 'Novice', 'A'),
             ('302', '201', 'Container', 'Novice', 'B'),
             ('303', '201', 'Container', 'Advanced', 'A'),
             ('304', '201', 'Container', 'Advanced', 'B'),
             ('305', '201', 'Interior', 'Novice', 'A'),
             ('306', '202', 'Container', 'Novice', 'B'),
             ('307', '201', 'Handler Discrimination', 'Advanced', 'A'),
             ('308', '201', 'Handler Discrimination', 'Excellent', 'B'),
             ('309', '201', 'Container', 'Superior', 'A'),
             ('310', '201', 'Exterior', 'Novice', 'A'),
             ('311', '201', 'Exterior', 'Advanced', 'C')) AS v(id, trial, element, level, section);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
SELECT pg_temp.id(n::text), 'MYK9-3826 Dog ' || n, 'Dog' || n, 'Beagle', 'active', pg_temp.id('011')
FROM generate_series(401, 408) AS n;
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT pg_temp.id(n::text), 'UKC', 'UKC3826' || n, true
FROM generate_series(401, 408) AS n;

INSERT INTO public.entry_carts (id, show_id, exhibitor_id, status)
SELECT pg_temp.id('501'), pg_temp.id('101'), p.id, 'active'
FROM public.exhibitor_profiles p WHERE p.auth_user_id = pg_temp.id('031');

-- ---------------------------------------------------------------------------
-- A1: an A section entry
-- ---------------------------------------------------------------------------
SELECT pg_temp.expect_eq(pg_temp.enter('701', '401', '301'), 'ok', 'A1 Container Novice A');
SELECT pg_temp.expect_eq(pg_temp.enter('702', '401', '302'), 'refused', 'A1 B of the same class');
SELECT pg_temp.expect_eq(pg_temp.enter('703', '401', '303'), 'refused', 'A1 a second A in the element');
SELECT pg_temp.expect_eq(pg_temp.enter('704', '401', '304'), 'refused', 'A1 a higher B');
SELECT pg_temp.expect_eq(pg_temp.enter('705', '401', '305'), 'ok', 'A1 A in another element');
SELECT pg_temp.expect_eq(pg_temp.enter('706', '401', '306'), 'ok', 'A1 B in another trial');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'INSERT INTO public.waitlist_entries (class_id, dog_id, position, joined_via) VALUES (%L, %L, 1, ''mail_in'')',
  pg_temp.id('303'), pg_temp.id('401'))), 'refused', 'A1 wait list for a second A');
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '401', '302'), 'refused', 'A1 cart line for the B');

-- A2: what a B section still allows, and the order does not matter
SELECT pg_temp.expect_eq(pg_temp.enter('707', '402', '302'), 'ok', 'A2 Container Novice B');
SELECT pg_temp.expect_eq(pg_temp.enter('708', '402', '303'), 'ok', 'A2 a higher A beside it');
SELECT pg_temp.expect_eq(pg_temp.enter('709', '403', '304'), 'ok', 'A2 Container Advanced B');
SELECT pg_temp.expect_eq(pg_temp.enter('710', '403', '302'), 'ok', 'A2 a lower B beside it');
SELECT pg_temp.expect_eq(pg_temp.enter('711', '403', '301'), 'refused', 'A2 a lower A');

-- A3: Handler Discrimination is an element; Excellent ranks above Advanced
SELECT pg_temp.expect_eq(pg_temp.enter('712', '404', '307'), 'ok', 'A3 HD Advanced A');
SELECT pg_temp.expect_eq(pg_temp.enter('713', '404', '308'), 'refused', 'A3 HD Excellent B above it');

-- A4: two cart lines
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '405', '301'), 'ok', 'A4 first line');
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '405', '303'), 'refused', 'A4 second A beside it');

-- A5: a pair held from before the rule (made here by relabelling a class) must not stop an upsert
-- of either entry, which is how check-in and scores can arrive.
SELECT pg_temp.expect_eq(pg_temp.enter('717', '408', '310'), 'ok', 'A5 Exterior Novice A');
SELECT pg_temp.expect_eq(pg_temp.enter('718', '408', '311'), 'ok', 'A5 a class outside the rule');
UPDATE public.classes SET section = 'A' WHERE id = pg_temp.id('311');
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'INSERT INTO public.entries (id, show_id, trial_id, class_id, dog_id, entry_status, entry_fee)
   SELECT id, show_id, trial_id, class_id, dog_id, entry_status, entry_fee FROM public.entries WHERE id = %L
   ON CONFLICT (id) DO UPDATE SET entry_status = ''checked-in''', pg_temp.id('717'))),
  'ok', 'A5 upsert of a held entry');

-- A6: a class change from one A to the next. The old entry cannot come back beside the new one,
-- and moving the change back works.
INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES (pg_temp.id('012'), 'Sam', 'Secretary3826', pg_temp.id('032'));
INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('012'), id, pg_temp.id('021'), true, pg_temp.id('032')
FROM public.roles WHERE name = 'secretary';
SELECT pg_temp.expect_eq(pg_temp.enter('714', '406', '301'), 'ok', 'A6 Novice A to move');
SELECT set_config('request.jwt.claims',
  json_build_object('sub', pg_temp.id('032'), 'role', 'authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub', pg_temp.id('032')::text, true);
SELECT public.move_up_entry(pg_temp.id('714'), pg_temp.id('303'), pg_temp.id('715'));
SELECT pg_temp.expect_eq(pg_temp.try(format(
  'UPDATE public.entries SET entry_status = ''confirmed'' WHERE id = %L', pg_temp.id('714'))),
  'refused', 'A6 the old entry cannot come back on its own');
SELECT public.reverse_move_up_entry(pg_temp.id('715'));
SELECT pg_temp.expect_eq(
  (SELECT entry_status || ':' || (SELECT (d.deleted_at IS NOT NULL)::text
     FROM public.entries d WHERE d.id = pg_temp.id('715'))
     FROM public.entries WHERE id = pg_temp.id('714')),
  'confirmed:true', 'A6 moving the change back restores the old entry');
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);

-- B1: the line goes in first, the desk enters the other section, then the exhibitor presses Pay.
DELETE FROM public.entry_cart_items WHERE cart_id = pg_temp.id('501');
SELECT pg_temp.expect_eq(pg_temp.cart_line('501', '407', '301'), 'ok', 'B1 Novice A saved in a cart');
SELECT pg_temp.expect_eq(pg_temp.enter('716', '407', '302'), 'ok', 'B1 the desk enters Novice B');
SELECT public.claim_cart_checkout(pg_temp.id('501'), pg_temp.id('801'));
SELECT pg_temp.expect_eq(
  (SELECT string_agg(h.outcome || ':' || coalesce(h.denial_reason, '-'), ',')
     FROM public.entry_carts c,
          LATERAL public.hold_cart_spots(c.id, pg_temp.id('801'), now() + interval '31 minutes', c.updated_at) h
    WHERE c.id = pg_temp.id('501')),
  'refused:ukc class rules', 'B1 Pay refuses the saved line');

-- C: the rule function is not callable by clients
SELECT pg_temp.expect_eq(
  has_function_privilege('authenticated',
    'private.class_pair_refused(text,text,text,text,text,text,text)', 'EXECUTE')::text,
  'false', 'C not callable by clients');

ROLLBACK;
