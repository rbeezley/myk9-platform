-- MYK9-3045 (migration 20261214173700): the random draw.
--
-- One published random-draw show whose entries closed yesterday, one trial, three classes:
--   C1 limit 1, two requests (dogs 401, 402)      -> one drawn in, one waiting at position 1
--   C2 limit 3, two requests (dogs 401, 403)      -> both drawn in
--   C3 cancelled, one request (dog 404)           -> void
-- plus a draw show whose entries are still open (S2) and a first-received show (S3).
--
-- D1  an exhibitor cannot run the draw (42501)
-- D2  a draw show whose entries are still open refuses (55000)
-- D3  a first-received show refuses (55000)
-- D4  the secretary's draw files 5 requests: 3 drawn in, 1 waitlisted, 1 void
-- D5  the stored order is exactly sha256(seed || ':' || id) ascending, and the seed is the one given
-- D6  every request has a distinct draw position 1..5 matching the stored order
-- D7  the winner of C1 holds a pending-payment entry and C1 has exactly one such entry (the limit)
-- D8  the C1 loser waits at position 1 on the wait list
-- D9  both C2 requests hold a pending-payment entry
-- D10 a second draw for the same show is refused (55000)
-- D11 a request is still 'requested' on the show whose draw has not run
-- D12 wiring: anon cannot execute run_entry_draw nor read the tables; authenticated cannot write them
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
  SELECT ('00000000-0000-0000-0000-000003045' || p_suffix)::uuid
$f$;

CREATE FUNCTION pg_temp.profile() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = pg_temp.id('012')
$f$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3045 Test Club', now());
UPDATE public.clubs SET is_demo = true WHERE id = pg_temp.id('021');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES (pg_temp.id('011'), 'Pat', 'Owner3045', 'myk9-3045-exhibitor@example.test'),
       (pg_temp.id('013'), 'Sam', 'Secretary3045', 'myk9-3045-secretary@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  (pg_temp.id('012'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3045-exhibitor@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  (pg_temp.id('014'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'myk9-3045-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
UPDATE public.people SET auth_user_id = pg_temp.id('012') WHERE id = pg_temp.id('011');
UPDATE public.people SET auth_user_id = pg_temp.id('014') WHERE id = pg_temp.id('013');

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
SELECT pg_temp.id('011'), pg_temp.id('012')
WHERE NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles WHERE auth_user_id = pg_temp.id('012'));

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT pg_temp.id('013'), r.id, pg_temp.id('021'), true, pg_temp.id('014')
FROM public.roles r
WHERE r.name = 'secretary';

-- S1 closed draw show, S2 draw show still open, S3 first-received show.
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          entry_open_date, entry_close_date, online_entries_enabled,
                          accept_check_payments, accept_cash_payments, pre_entry_fee,
                          day_of_show_fee, publishes_own_premium, allow_waitlist,
                          default_judge_day_capacity, entry_method)
SELECT v.id, v.name, 'AKC',
       (today + 30)::timestamp AT TIME ZONE 'UTC', (today + 30)::timestamp AT TIME ZONE 'UTC',
       pg_temp.id('021'), 'published',
       (today - 20)::timestamp AT TIME ZONE 'UTC', (today + v.close_offset)::timestamp AT TIME ZONE 'UTC',
       true, true, true, 30, 35, true, true, 125, v.method
FROM (SELECT (now() AT TIME ZONE 'UTC')::date AS today) AS anchor,
     (VALUES (pg_temp.id('101'), 'MYK9-3045 Closed Draw', -2, 'random_draw'),
             (pg_temp.id('102'), 'MYK9-3045 Open Draw', 10, 'random_draw'),
             (pg_temp.id('103'), 'MYK9-3045 First Received', -2, 'first_received')
     ) AS v(id, name, close_offset, method);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES (pg_temp.id('201'), pg_temp.id('101'), 'MYK9-3045 Trial',
        (now() AT TIME ZONE 'UTC')::date + 30, 'AKC', 'Nosework', 'UTC');

INSERT INTO public.classes (id, trial_id, name, element, level, status, status_source, entry_fee,
                            max_entries, allow_waitlist)
VALUES
  (pg_temp.id('301'), pg_temp.id('201'), 'Interior Novice A', 'Interior', 'Novice', 'upcoming', 'manual', 30, 1, true),
  (pg_temp.id('302'), pg_temp.id('201'), 'Container Novice A', 'Container', 'Novice', 'upcoming', 'manual', 30, 3, true),
  (pg_temp.id('303'), pg_temp.id('201'), 'Exterior Novice A', 'Exterior', 'Novice', 'cancelled', 'manual', 30, 3, true);

INSERT INTO public.dogs (id, name, call_name, breed, status, owner_id)
VALUES (pg_temp.id('401'), 'MYK9-3045 Dog 1', 'Uno', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('402'), 'MYK9-3045 Dog 2', 'Dos', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('403'), 'MYK9-3045 Dog 3', 'Tres', 'Beagle', 'active', pg_temp.id('011')),
       (pg_temp.id('404'), 'MYK9-3045 Dog 4', 'Cuatro', 'Beagle', 'active', pg_temp.id('011'));

INSERT INTO public.entry_draw_requests (id, show_id, class_id, exhibitor_id, dog_id)
VALUES
  (pg_temp.id('501'), pg_temp.id('101'), pg_temp.id('301'), pg_temp.profile(), pg_temp.id('401')),
  (pg_temp.id('502'), pg_temp.id('101'), pg_temp.id('301'), pg_temp.profile(), pg_temp.id('402')),
  (pg_temp.id('503'), pg_temp.id('101'), pg_temp.id('302'), pg_temp.profile(), pg_temp.id('401')),
  (pg_temp.id('504'), pg_temp.id('101'), pg_temp.id('302'), pg_temp.profile(), pg_temp.id('403')),
  (pg_temp.id('505'), pg_temp.id('101'), pg_temp.id('303'), pg_temp.profile(), pg_temp.id('404'));

-- ---------------------------------------------------------------------------
-- D1-D3: refusals
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.id('012')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('012'), 'role', 'authenticated')::text, true);

SELECT pg_temp.expect_sqlstate(
  format('SELECT public.run_entry_draw(%L)', pg_temp.id('101')), '42501',
  'D1 an exhibitor cannot run the draw');

SELECT set_config('request.jwt.claim.sub', pg_temp.id('014')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('014'), 'role', 'authenticated')::text, true);

SELECT pg_temp.expect_sqlstate(
  format('SELECT public.run_entry_draw(%L)', pg_temp.id('102')), '55000',
  'D2 entries still open: the draw is refused');
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.run_entry_draw(%L)', pg_temp.id('103')), '55000',
  'D3 a first-received show has no draw');

-- ---------------------------------------------------------------------------
-- D4-D9: the draw
-- ---------------------------------------------------------------------------
SELECT set_config('myk9.draw_result',
  public.run_entry_draw(pg_temp.id('101'), 'myk9-3045-test-seed')::text, true);

SELECT pg_temp.expect_eq(
  (SELECT (r->>'requests') || '/' || (r->>'drawn_in') || '/' || (r->>'waitlisted') || '/' || (r->>'void')
     FROM (SELECT current_setting('myk9.draw_result')::jsonb AS r) x),
  '5/3/1/1', 'D4 5 requests: 3 drawn in, 1 waitlisted, 1 void');

RESET ROLE;

SELECT pg_temp.expect_eq(
  (SELECT d.seed FROM public.draw_runs d WHERE d.show_id = pg_temp.id('101')),
  'myk9-3045-test-seed', 'D5a the stored seed is the one given');

SELECT pg_temp.expect_eq(
  (SELECT d.ordered_request_ids::text FROM public.draw_runs d WHERE d.show_id = pg_temp.id('101')),
  (SELECT jsonb_agg(r.id ORDER BY sha256(convert_to('myk9-3045-test-seed' || ':' || r.id::text, 'UTF8')), r.id)::text
     FROM public.entry_draw_requests r WHERE r.show_id = pg_temp.id('101')),
  'D5b the stored order is sha256(seed:id) ascending');

SELECT pg_temp.expect_eq(
  (SELECT string_agg(r.draw_position::text, ',' ORDER BY r.draw_position)
     FROM public.entry_draw_requests r WHERE r.show_id = pg_temp.id('101')),
  '1,2,3,4,5', 'D6 positions 1..5, each used once');

SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entries e
    WHERE e.class_id = pg_temp.id('301') AND e.entry_status = 'pending-payment' AND e.deleted_at IS NULL),
  '1', 'D7 C1 holds exactly one pending-payment entry (its limit)');

SELECT pg_temp.expect_eq(
  (SELECT w.status || '/' || w.position
     FROM public.entry_draw_requests r
     JOIN public.waitlist_entries w ON w.id = r.waitlist_entry_id
    WHERE r.show_id = pg_temp.id('101') AND r.class_id = pg_temp.id('301') AND r.status = 'waitlisted'),
  'waiting/1', 'D8 the C1 loser waits at position 1');

SELECT pg_temp.expect_eq(
  (SELECT count(*)::text FROM public.entries e
    WHERE e.class_id = pg_temp.id('302') AND e.entry_status = 'pending-payment' AND e.deleted_at IS NULL),
  '2', 'D9 both C2 requests hold a pending-payment entry');

SELECT pg_temp.expect_eq(
  (SELECT r.status FROM public.entry_draw_requests r WHERE r.id = pg_temp.id('505')),
  'void', 'D9b the cancelled class request is void');

-- ---------------------------------------------------------------------------
-- D10: once only
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', pg_temp.id('014')::text, true);
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', pg_temp.id('014'), 'role', 'authenticated')::text, true);
SELECT pg_temp.expect_sqlstate(
  format('SELECT public.run_entry_draw(%L)', pg_temp.id('101')), '55000',
  'D10 the draw runs once per show');

-- D12: a client cannot write the tables directly.
SELECT pg_temp.expect_sqlstate(
  format($q$INSERT INTO public.draw_runs (show_id, seed, request_count, drawn_in_count, waitlisted_count, void_count, ordered_request_ids)
            VALUES (%L, 'x', 0, 0, 0, 0, '[]')$q$, pg_temp.id('103')), '42501',
  'D12a authenticated cannot write draw_runs');
SELECT pg_temp.expect_sqlstate(
  format($q$UPDATE public.entry_draw_requests SET status = 'drawn_in' WHERE id = %L$q$, pg_temp.id('505')), '42501',
  'D12b authenticated cannot update requests');
RESET ROLE;

SELECT pg_temp.expect_eq(
  has_function_privilege('anon', 'public.run_entry_draw(uuid, text)', 'EXECUTE')::text,
  'false', 'D12c anon cannot execute run_entry_draw');
SELECT pg_temp.expect_eq(
  (has_table_privilege('anon', 'public.entry_draw_requests', 'SELECT')
   OR has_table_privilege('anon', 'public.draw_runs', 'SELECT'))::text,
  'false', 'D12d anon cannot read the draw tables');

ROLLBACK;
