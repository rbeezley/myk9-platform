-- MYK9-3072 (migration 20261215104700): two ways a draw show could be entered before its draw.
--
-- C1 an expired cart with items on a draw show cannot be reactivated or fulfilled before the draw (55000)
-- C2 an expired empty cart on a draw show can be reactivated
-- C3 a first-received show recovers expired carts as before
-- C4 after the draw an expired cart on that show recovers
-- P1 shows.entry_draw_ran_at cannot be written or inserted by anyone but the draw (42501)
-- P2 the draw stamps it with draw_runs.run_at; unrelated edits keep it; clearing is refused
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
  SELECT ('00000000-0000-0000-0000-000003072' || p_suffix)::uuid
$f$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3072 Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'OwnerX3072', 'myk9-3072x-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'SecretaryX3072', 'myk9-3072x-sec@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3072x-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3072x-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r
WHERE r.name = 'secretary';

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 20)::timestamp AT TIME ZONE 'UTC', (today - 2)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125, v.method
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3072 X Draw', 'random_draw'),
             (pg_temp.id('102'), 'MYK9-3072 X First', 'first_received'),
             (pg_temp.id('103'), 'MYK9-3072 X Cart Lock', 'first_received'),
             (pg_temp.id('104'), 'MYK9-3072 X Fulfilling Only', 'first_received'),
             (pg_temp.id('105'), 'MYK9-3072 X Empty Draw', 'random_draw')
     ) AS v(id, name, method);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'T1', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('202'), pg_temp.id('102'), 'T2', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('203'), pg_temp.id('103'), 'T3', (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee, max_entries, allow_waitlist)
VALUES (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true),
       (pg_temp.id('302'), pg_temp.id('202'), 'Interior Novice B', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true),
       (pg_temp.id('303'), pg_temp.id('203'), 'Interior Novice C', 'Interior', 'Novice', 'upcoming', 'manual', 30, 3, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3072x Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3072x Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3072x Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011'));

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('401'), 'AKC', 'SR30720001', true),
       (pg_temp.id('402'), 'AKC', 'SR30720002', true),
       (pg_temp.id('403'), 'AKC', 'SR30720003', true);

CREATE FUNCTION pg_temp.profile() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012')
$f$;

-- C1: an expired cart with items cannot be reactivated on a draw show before its draw.
-- The cart line goes in while the show is still first-received, then the cart lapses and the show switches.
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
VALUES (pg_temp.id('501'), pg_temp.profile(), pg_temp.id('103'), 'active');
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('501'), pg_temp.id('401'), pg_temp.id('303'), 3000);
UPDATE public.entry_carts SET status = 'expired' WHERE id = pg_temp.id('501');
UPDATE public.shows SET entry_method = 'random_draw' WHERE id = pg_temp.id('103');
-- Only service_role may reactivate a cart (entry_carts_protect_status): stripe-checkout's recovery runs as it.
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.entry_carts SET status = ''active'' WHERE id = %L', pg_temp.id('501')),
  '55000', 'C1a recovering an expired cart with items on a draw show is refused');
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.entry_carts SET status = ''fulfilling'' WHERE id = %L', pg_temp.id('501')),
  '55000', 'C1b fulfilling it is refused too');
RESET ROLE;

-- C2: an expired EMPTY cart on a draw show may come back (it cannot take a line anyway).
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
VALUES (pg_temp.id('502'), pg_temp.profile(), pg_temp.id('101'), 'expired');
SET LOCAL ROLE service_role;
UPDATE public.entry_carts SET status = 'active' WHERE id = pg_temp.id('502');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT status FROM public.entry_carts WHERE id = pg_temp.id('502')), 'active',
  'C2 an empty cart on a draw show can be reactivated');

-- C3: a first-received show recovers expired carts as before.
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
VALUES (pg_temp.id('503'), pg_temp.profile(), pg_temp.id('102'), 'active');
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('503'), pg_temp.id('402'), pg_temp.id('302'), 3000);
UPDATE public.entry_carts SET status = 'expired' WHERE id = pg_temp.id('503');
SET LOCAL ROLE service_role;
UPDATE public.entry_carts SET status = 'active' WHERE id = pg_temp.id('503');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT status FROM public.entry_carts WHERE id = pg_temp.id('503')), 'active',
  'C3 a first-received show recovers an expired cart');

-- P1: nobody but the draw writes shows.entry_draw_ran_at.
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_draw_ran_at = now() WHERE id = %L', pg_temp.id('101')),
  '42501', 'P1a a direct write of the draw-ran time is refused');
SELECT pg_temp.expect_sqlstate(
  format('INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status, entry_draw_ran_at) VALUES (%L, ''X'', ''AKC'', now(), now(), %L, ''draft'', now())',
         pg_temp.id('109'), pg_temp.id('021')),
  '42501', 'P1b a new show cannot start with a draw-ran time');
SELECT pg_temp.expect_eq(
  (SELECT (entry_draw_ran_at IS NULL)::text FROM public.shows WHERE id = pg_temp.id('101')), 'true',
  'P1c a draw show starts with no draw-ran time');

-- P2: the draw stamps the show with its run time, and an unrelated show edit keeps it.
INSERT INTO public.entry_draw_requests (show_id, class_id, dog_id, exhibitor_id, status)
VALUES (pg_temp.id('101'), pg_temp.id('301'), pg_temp.id('403'), pg_temp.profile(), 'requested');
SELECT set_config('request.jwt.claim.sub', pg_temp.id('014')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('014'), 'role', 'authenticated')::text, true);
SELECT public.run_entry_draw(pg_temp.id('101'));
SELECT pg_temp.expect_eq(
  (SELECT (s.entry_draw_ran_at = d.run_at)::text
   FROM public.shows s JOIN public.draw_runs d ON d.show_id = s.id
   WHERE s.id = pg_temp.id('101')),
  'true', 'P2a the draw copies its run time to the show');
SELECT pg_temp.expect_eq(
  current_setting('myk9.entry_draw_running', true), '',
  'P2b the draw lowers its setting afterwards');
UPDATE public.shows SET name = 'MYK9-3072 X Draw renamed' WHERE id = pg_temp.id('101');
SELECT pg_temp.expect_eq(
  (SELECT (entry_draw_ran_at IS NOT NULL)::text FROM public.shows WHERE id = pg_temp.id('101')), 'true',
  'P2c an unrelated edit keeps the draw-ran time');
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_draw_ran_at = NULL WHERE id = %L', pg_temp.id('101')),
  '42501', 'P2d clearing it is refused');

-- C4: after the draw, an expired cart with items on that show recovers.
UPDATE public.entry_carts SET status = 'abandoned' WHERE id = pg_temp.id('502');
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
VALUES (pg_temp.id('504'), pg_temp.profile(), pg_temp.id('101'), 'active');
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('504'), pg_temp.id('402'), pg_temp.id('301'), 3000);
UPDATE public.entry_carts SET status = 'expired' WHERE id = pg_temp.id('504');
SET LOCAL ROLE service_role;
UPDATE public.entry_carts SET status = 'active' WHERE id = pg_temp.id('504');
RESET ROLE;
SELECT pg_temp.expect_eq(
  (SELECT status FROM public.entry_carts WHERE id = pg_temp.id('504')), 'active',
  'C4 once the draw has run, an expired cart recovers like any other');

ROLLBACK;
