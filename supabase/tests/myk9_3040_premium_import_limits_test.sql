-- MYK9-3040: who may spend a premium reading, and how many. The function calls a paid model,
-- so the limits are the only thing between one account and the bill. All fixtures roll back.

BEGIN;

CREATE FUNCTION pg_temp.id(p_suffix text)
RETURNS uuid LANGUAGE sql IMMUTABLE AS $f$
  SELECT ('00000000-0000-0000-0000-000003040' || p_suffix)::uuid
$f$;

-- Reserve as service_role and compare the refusal ('ok' when a row was reserved).
CREATE FUNCTION pg_temp.expect_reserve(p_user text, p_club text, p_expected text, p_label text)
RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  v_actual text;
  v_attempt uuid;
BEGIN
  SELECT COALESCE(r.refusal, 'ok'), r.attempt_id INTO v_actual, v_attempt
  FROM public.reserve_premium_import(pg_temp.id(p_user), pg_temp.id(p_club)) r;
  -- Finished as failed, so the daily limits are what is being counted here.
  UPDATE public.premium_import_attempts SET outcome = 'failed' WHERE id = v_attempt;
  IF v_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL %: got %, expected %', p_label, v_actual, p_expected;
  END IF;
  RAISE NOTICE 'PASS %', p_label;
END;
$f$;

GRANT EXECUTE ON FUNCTION pg_temp.id(text) TO service_role;
GRANT EXECUTE ON FUNCTION pg_temp.expect_reserve(text, text, text, text) TO service_role;

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT pg_temp.id(s), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'myk9-3040-' || s || '@example.test', '', now(), now(), now(), '{}', '{}',
       false, false, false
FROM (SELECT lpad(n::text, 3, '0') AS s FROM generate_series(1, 9) n) AS users;

INSERT INTO public.clubs (id, name, authorized_at)
VALUES (pg_temp.id('021'), 'MYK9-3040 New Club', now()),
       (pg_temp.id('022'), 'MYK9-3040 Waiting Club', NULL),
       (pg_temp.id('023'), 'MYK9-3040 Club With A Show', now()),
       (pg_temp.id('024'), 'MYK9-3040 Well Read Club', now()),
       (pg_temp.id('025'), 'MYK9-3040 Nearly Read Club', now());
UPDATE public.clubs SET is_demo = true
WHERE id IN (pg_temp.id('021'), pg_temp.id('022'), pg_temp.id('023'), pg_temp.id('024'), pg_temp.id('025'));

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES (pg_temp.id('101'), 'MYK9-3040 Show', 'AKC', now() + interval '30 days',
        now() + interval '30 days', pg_temp.id('023'), 'draft');

-- Ten successful readings from long ago: the club total, not the daily limits.
INSERT INTO public.premium_import_attempts (auth_user_id, club_id, attempted_at, outcome)
SELECT pg_temp.id('009'), pg_temp.id('024'), now() - interval '30 days', 'succeeded'
FROM generate_series(1, 10);

-- Nine, and a tenth still running.
INSERT INTO public.premium_import_attempts (auth_user_id, club_id, attempted_at, outcome)
SELECT pg_temp.id('009'), pg_temp.id('025'), now() - interval '30 days', 'succeeded'
FROM generate_series(1, 9);
INSERT INTO public.premium_import_attempts (auth_user_id, club_id) VALUES (pg_temp.id('009'), pg_temp.id('025'));

DO $$
BEGIN
  IF has_table_privilege('anon', 'public.premium_import_attempts', 'SELECT')
     OR has_table_privilege('authenticated', 'public.premium_import_attempts', 'SELECT')
     OR has_table_privilege('authenticated', 'public.premium_import_attempts', 'INSERT')
     OR has_function_privilege('authenticated', 'public.reserve_premium_import(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.reserve_premium_import(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.prune_premium_import_attempts()', 'EXECUTE')
  THEN
    RAISE EXCEPTION 'FAIL grants: browser roles can reach premium import limits';
  END IF;
  RAISE NOTICE 'PASS grants';
END $$;

SET LOCAL ROLE service_role;

SELECT pg_temp.expect_reserve('001', '022', 'club_not_approved', 'a club still waiting is refused');
SELECT pg_temp.expect_reserve('001', '023', 'club_has_shows', 'a club with a show is refused');
SELECT pg_temp.expect_reserve('001', '024', 'club_total', 'ten successful readings per club');
SELECT pg_temp.expect_reserve('008', '025', 'club_total', 'a running reading holds the tenth place');
UPDATE public.premium_import_attempts SET attempted_at = now() - interval '11 minutes'
WHERE club_id = pg_temp.id('025') AND outcome = 'pending';
SELECT pg_temp.expect_reserve('008', '025', 'ok', 'an abandoned reading gives it back');
DELETE FROM public.premium_import_attempts WHERE club_id = pg_temp.id('025');

SELECT pg_temp.expect_reserve('001', '021', 'ok', 'first of the day');
SELECT pg_temp.expect_reserve('001', '021', 'ok', 'second of the day');
SELECT pg_temp.expect_reserve('001', '021', 'ok', 'third of the day');
SELECT pg_temp.expect_reserve('001', '021', 'user_daily', 'fourth is refused');

-- 3 so far. Five more accounts take the platform to 18, then two to 20.
SELECT pg_temp.expect_reserve(u, '021', 'ok', 'platform fill ' || u || ' ' || n)
FROM unnest(ARRAY['002', '003', '004', '005', '006']) AS u, generate_series(1, 3) AS n;
SELECT pg_temp.expect_reserve('007', '021', 'ok', 'platform 19');
SELECT pg_temp.expect_reserve('007', '021', 'ok', 'platform 20');
SELECT pg_temp.expect_reserve('008', '021', 'platform_daily', 'the platform total holds');

RESET ROLE;
ROLLBACK;
