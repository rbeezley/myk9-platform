-- MYK9-3045 (migration 20261215031700): a random-draw show takes no entry and no cart line before the draw.
--
-- E1 an entry insert on a draw show is refused (55000), by show_id and by class alone
-- E2 a cart line on a draw show is refused (55000)
-- E3 a first-received show is untouched (entry and cart line succeed)
-- E4 a live cart on a first-received show locks the entry method (55000); an abandoned one does not
-- E5 the draw itself still promotes winners into entries
-- E6 once the draw has run, the show takes entries and cart lines like any other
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
  SELECT ('00000000-0000-0000-0000-000003047' || p_suffix)::uuid
$f$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3045 Enforce Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'OwnerE3045', 'myk9-3045e-a@example.test'),
       (pg_temp.id('013'), 'Sam', 'SecretaryE3045', 'myk9-3045e-sec@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3045e-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3045e-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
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
     (VALUES (pg_temp.id('101'), 'MYK9-3045 E Draw', 'random_draw'),
             (pg_temp.id('102'), 'MYK9-3045 E First', 'first_received'),
             (pg_temp.id('103'), 'MYK9-3045 E Cart Lock', 'first_received'),
             (pg_temp.id('104'), 'MYK9-3045 E Fulfilling Only', 'first_received'),
             (pg_temp.id('105'), 'MYK9-3045 E Empty Draw', 'random_draw')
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
VALUES (pg_temp.id('401'), 'MYK9-3045e Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3045e Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3045e Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011'));

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES (pg_temp.id('401'), 'AKC', 'SR30470001', true),
       (pg_temp.id('402'), 'AKC', 'SR30470002', true),
       (pg_temp.id('403'), 'AKC', 'SR30470003', true);

CREATE FUNCTION pg_temp.profile() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012')
$f$;

-- E1
SELECT pg_temp.expect_sqlstate(
  format('INSERT INTO public.entries (dog_id, show_id, class_id, trial_id, entry_status) VALUES (%L, %L, %L, %L, ''confirmed'')',
         pg_temp.id('401'), pg_temp.id('101'), pg_temp.id('301'), pg_temp.id('201')),
  '55000', 'E1a an entry on a draw show is refused');
SELECT pg_temp.expect_sqlstate(
  format('INSERT INTO public.entries (dog_id, class_id, entry_status) VALUES (%L, %L, ''confirmed'')',
         pg_temp.id('401'), pg_temp.id('301')),
  '55000', 'E1b an entry found by class alone is refused');

-- E1c: restoring a soft-deleted entry is refused the same way
SELECT set_config('myk9.entry_draw_running', 'on', true);
INSERT INTO public.entries (id, dog_id, show_id, class_id, trial_id, entry_status, deleted_at)
VALUES (pg_temp.id('601'), pg_temp.id('402'), pg_temp.id('101'), pg_temp.id('301'), pg_temp.id('201'), 'confirmed', now());
SELECT set_config('myk9.entry_draw_running', '', true);
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.entries SET deleted_at = NULL WHERE id = %L', pg_temp.id('601')),
  '55000', 'E1c restoring an entry on a draw show before the draw is refused');

-- E2
INSERT INTO public.entry_carts (id, exhibitor_id, show_id)
VALUES (pg_temp.id('501'), pg_temp.profile(), pg_temp.id('101')),
       (pg_temp.id('502'), pg_temp.profile(), pg_temp.id('102'));
SELECT pg_temp.expect_sqlstate(
  format('INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents) VALUES (%L, %L, %L, 3000)',
         pg_temp.id('501'), pg_temp.id('401'), pg_temp.id('301')),
  '55000', 'E2 a cart line on a draw show is refused');

-- E3
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('502'), pg_temp.id('401'), pg_temp.id('302'), 3000);
INSERT INTO public.entries (id, dog_id, show_id, class_id, trial_id, entry_status)
VALUES (pg_temp.id('701'), pg_temp.id('402'), pg_temp.id('102'), pg_temp.id('302'), pg_temp.id('202'), 'confirmed');
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entries WHERE id = pg_temp.id('701')), '1',
  'E3 a first-received show takes entries and cart lines as before');

-- E4
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
VALUES (pg_temp.id('503'), pg_temp.profile(), pg_temp.id('103'), 'active');
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_method = ''random_draw'' WHERE id = %L', pg_temp.id('103')),
  '55000', 'E4a a live cart locks the method');
UPDATE public.entry_carts SET status = 'abandoned' WHERE id = pg_temp.id('503');
UPDATE public.shows SET entry_method = 'random_draw' WHERE id = pg_temp.id('103');
SELECT pg_temp.expect_eq(
  (SELECT entry_method FROM public.shows WHERE id = pg_temp.id('103')), 'random_draw',
  'E4b an abandoned cart does not');

-- E7a: the phase the wizard reads
SELECT pg_temp.expect_eq(public.show_entry_phase(pg_temp.id('101')), 'random_draw', 'E7a a draw show before its draw');
SELECT pg_temp.expect_eq(public.show_entry_phase(pg_temp.id('102')), 'first_received', 'E7b a first-received show');

-- E5: the draw promotes a winner into an entry through the seeded runner.
INSERT INTO public.entry_draw_requests (show_id, class_id, dog_id, exhibitor_id, status)
VALUES (pg_temp.id('101'), pg_temp.id('301'), pg_temp.id('401'), pg_temp.profile(), 'requested');
SELECT set_config('request.jwt.claim.sub', pg_temp.id('014')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('014'), 'role', 'authenticated')::text, true);
SELECT public.run_entry_draw(pg_temp.id('101'));
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entries
   WHERE show_id = pg_temp.id('101') AND dog_id = pg_temp.id('401')), '1',
  'E5 the draw still admits its winner');

SELECT pg_temp.expect_eq(public.show_entry_phase(pg_temp.id('101')), 'first_received', 'E7c after its draw the show is ordinary');

-- E4c: a cart being fulfilled also locks the method
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
VALUES (pg_temp.id('504'), pg_temp.profile(), pg_temp.id('104'), 'fulfilling');
SELECT pg_temp.expect_sqlstate(
  format('UPDATE public.shows SET entry_method = ''random_draw'' WHERE id = %L', pg_temp.id('104')),
  '55000', 'E4c a cart being fulfilled is the only thing locking the method');

-- E6: after the draw the show is ordinary.
INSERT INTO public.entries (dog_id, show_id, class_id, trial_id, entry_status)
VALUES (pg_temp.id('402'), pg_temp.id('101'), pg_temp.id('301'), pg_temp.id('201'), 'confirmed');
INSERT INTO public.entry_cart_items (cart_id, dog_id, class_id, entry_fee_cents)
VALUES (pg_temp.id('501'), pg_temp.id('403'), pg_temp.id('301'), 3000);
SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entry_cart_items WHERE cart_id = pg_temp.id('501')), '1',
  'E6 after the draw the show takes entries and cart lines');

-- E8: a closed draw show with no requests can still run (and so close) its draw.
SELECT public.run_entry_draw(pg_temp.id('105'));
SELECT pg_temp.expect_eq(
  (SELECT request_count::text FROM public.draw_runs WHERE show_id = pg_temp.id('105')), '0',
  'E8 an empty draw can be run');

ROLLBACK;
