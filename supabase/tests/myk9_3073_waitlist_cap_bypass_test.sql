-- MYK9-3073 (migration 20261215171700): the wait-list size cannot be bypassed.
--
-- One published random-draw show whose entries closed two days ago, waitlist_limit = 1, one trial and one class
-- (limit 1) with three requests (dogs 401, 402, 403).
--
-- W1  an exhibitor cannot insert a waitlist_entries row directly (RLS, no INSERT policy)
-- W2  a secretary cannot insert one directly either
-- W3  the draw files 3 requests: 1 drawn in, 1 waitlisted, 1 unplaced
-- W4  the show holds exactly one 'waiting' row (the cap), and the unplaced request has none
-- W5  draw_runs records the unplaced count; the request status is 'unplaced'
-- W6  a show with no cap files every leftover (control: 1 drawn in, 2 waitlisted)
-- W7  a dog already on the wait list that wins its class in the draw does not keep a slot: with a cap of 1,
--     one leftover is still filed (2 drawn in, 1 waitlisted, 0 unplaced), whatever the drawn order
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
  SELECT ('00000000-0000-0000-0000-000003073' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.profile() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012')
$f$;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3073 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Owner3073', 'myk9-3073-exhibitor@example.test'),
       (pg_temp.id('013'), 'Sam', 'Secretary3073', 'myk9-3073-secretary@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3073-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3073-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r
WHERE r.name = 'secretary';

-- S1 capped (limit 1), S2 uncapped; both random draw, entries closed two days ago.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method, waitlist_limit)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 20)::timestamp AT TIME ZONE 'UTC', (today - 2)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125, 'random_draw', v.wl_limit
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3073 Capped Draw', 1),
             (pg_temp.id('102'), 'MYK9-3073 Uncapped Draw', NULL::integer),
             (pg_temp.id('103'), 'MYK9-3073 Existing Row Draw', 1)) AS v(id, name, wl_limit);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-3073 Trial A',
        (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('202'), pg_temp.id('102'), 'MYK9-3073 Trial B',
        (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC'),
       (pg_temp.id('203'), pg_temp.id('103'), 'MYK9-3073 Trial C',
        (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('302'), pg_temp.id('202'), 'Interior Novice B', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('303'), pg_temp.id('203'), 'Interior Novice C', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('304'), pg_temp.id('203'), 'Container Novice C', 'Container', 'Novice', 'upcoming', 'manual', 30, 1, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3073 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3073 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3073 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011'));

INSERT INTO public.entry_draw_requests (id, show_id, class_id, exhibitor_id, dog_id)
VALUES
  (pg_temp.id('501'), pg_temp.id('101'), pg_temp.id('301'), pg_temp.profile(), pg_temp.id('401')),
  (pg_temp.id('502'), pg_temp.id('101'), pg_temp.id('301'), pg_temp.profile(), pg_temp.id('402')),
  (pg_temp.id('503'), pg_temp.id('101'), pg_temp.id('301'), pg_temp.profile(), pg_temp.id('403')),
  (pg_temp.id('511'), pg_temp.id('102'), pg_temp.id('302'), pg_temp.profile(), pg_temp.id('401')),
  (pg_temp.id('512'), pg_temp.id('102'), pg_temp.id('302'), pg_temp.profile(), pg_temp.id('402')),
  (pg_temp.id('513'), pg_temp.id('102'), pg_temp.id('302'), pg_temp.profile(), pg_temp.id('403')),
  (pg_temp.id('521'), pg_temp.id('103'), pg_temp.id('303'), pg_temp.profile(), pg_temp.id('401')),
  (pg_temp.id('522'), pg_temp.id('103'), pg_temp.id('304'), pg_temp.profile(), pg_temp.id('402')),
  (pg_temp.id('523'), pg_temp.id('103'), pg_temp.id('304'), pg_temp.profile(), pg_temp.id('403'));

-- The secretary already waitlisted dog 401 in class 303 (empty), which fills the cap of 1 on its own.
INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
VALUES (pg_temp.id('303'), pg_temp.profile(), pg_temp.id('401'), 1, 'mail_in');

-- W1: an exhibitor, a direct insert for their own dog.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.id('012')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('012'), 'role', 'authenticated')::text, true);

SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
            VALUES (%L, %L, %L, 1, 'online')$q$,
         pg_temp.id('301'), pg_temp.profile(), pg_temp.id('401')),
  '42501', 'W1 an exhibitor cannot insert a wait-list row directly');

-- W2: the secretary.
SELECT set_config('request.jwt.claim.sub', pg_temp.id('014')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('014'), 'role', 'authenticated')::text, true);

SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.waitlist_entries (class_id, exhibitor_id, dog_id, position, joined_via)
            VALUES (%L, %L, %L, 1, 'mail_in')$q$,
         pg_temp.id('301'), pg_temp.profile(), pg_temp.id('401')),
  '42501', 'W2 a secretary cannot insert a wait-list row directly');

-- W3: the draws.
SELECT set_config('myk9.draw_capped', public.run_entry_draw(pg_temp.id('101'))::text, true);
SELECT set_config('myk9.draw_open', public.run_entry_draw(pg_temp.id('102'))::text, true);
-- S3 runs with a fixed seed that draws request 521 (the dog already on the wait list) LAST, the order in which an
-- in-loop cap wrongly refuses the leftover. The seed is searched, so the test never depends on luck.
RESET ROLE;
SELECT set_config('myk9.seed_w7', (
  SELECT 'w7-' || n FROM generate_series(1, 500) n
   WHERE (SELECT r.id FROM public.entry_draw_requests r WHERE r.show_id = pg_temp.id('103')
           ORDER BY sha256(convert_to('w7-' || n || ':' || r.id::text, 'UTF8')) DESC, r.id DESC LIMIT 1) = pg_temp.id('521')
   LIMIT 1), true);
SELECT pg_temp.expect_eq((current_setting('myk9.seed_w7') IS NOT NULL AND current_setting('myk9.seed_w7') <> '')::text,
  'true', 'W7 a seed that draws request 521 last exists');
SELECT set_config('myk9.draw_existing',
  private.run_entry_draw_seeded(pg_temp.id('103'), current_setting('myk9.seed_w7'))::text, true);
RESET ROLE;

SELECT pg_temp.expect_eq(
  (SELECT (r->>'drawn_in') || '/' || (r->>'waitlisted') || '/' || (r->>'unplaced')
     FROM (SELECT current_setting('myk9.draw_capped')::jsonb AS r) x),
  '1/1/1', 'W3 capped show: 1 drawn in, 1 waitlisted, 1 unplaced');

SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.waitlist_entries w WHERE w.class_id = pg_temp.id('301') AND w.status = 'waiting'),
  '1', 'W4a the capped show holds exactly one waiting row');

SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entry_draw_requests r
     WHERE r.show_id = pg_temp.id('101') AND r.status = 'unplaced' AND r.waitlist_entry_id IS NULL),
  '1', 'W4b the unplaced request has no wait-list row');

SELECT pg_temp.expect_eq(
  (SELECT d.unplaced_count::text FROM public.draw_runs d WHERE d.show_id = pg_temp.id('101')),
  '1', 'W5 draw_runs records the unplaced count');

SELECT pg_temp.expect_eq(
  (SELECT (r->>'drawn_in') || '/' || (r->>'waitlisted') || '/' || (r->>'unplaced')
     FROM (SELECT current_setting('myk9.draw_open')::jsonb AS r) x),
  '1/2/0', 'W6 an uncapped show files every leftover');

SELECT pg_temp.expect_eq(
  (SELECT (r->>'drawn_in') || '/' || (r->>'waitlisted') || '/' || (r->>'unplaced')
     FROM (SELECT current_setting('myk9.draw_existing')::jsonb AS r) x),
  '2/1/0', 'W7 a dog already waitlisted that wins its class leaves its slot free');

ROLLBACK;
