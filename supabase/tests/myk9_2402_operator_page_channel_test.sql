-- MYK9-2402 (PR1): the phone channel for urgent operator alerts.
-- Migration: 20261129051700_myk9_2402_operator_page_channel.sql.
--
-- Covers:
--   1. CHECKs: an urgent row needs a page_kind from the allowlist and a page_state; a
--      non-urgent row has no page_state.
--   2. The insert trigger posts to page-operator for an open urgent row only: not for an
--      ordinary row, not for a dedupe hit (23505), not for a row stored already resolved.
--   3. Recipients: every site admin with an account, through the public RPC, as
--      service_role; not a site admin without an account, an expired one, or another role.
--   4. Grants: neither recipients function nor the trigger function is executable by anon
--      or authenticated; service_role may execute the public RPC.
--   5. operator_page_tests: anon reaches nothing; a site admin reads only their own rows;
--      confirm_operator_page_test confirms only the caller's own test, once, and refuses
--      a caller who is not a site admin.
-- The delivery lease, the due list, the endpoint allowlist and the trigger's enqueue error
-- are in myk9_2402_operator_page_lease_test.sql.
--
-- Posts are observed in net.http_request_queue: pg_net only enqueues there and its worker
-- sends after COMMIT, so inside this rolled-back transaction nothing leaves the database.
-- The Vault secrets the trigger reads are created in-transaction when absent (the CI
-- database has none), pointing at a closed loopback port.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'edge_function_base_url') THEN
    PERFORM vault.create_secret('http://127.0.0.1:9/functions/v1', 'edge_function_base_url');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'push_webhook_secret') THEN
    PERFORM vault.create_secret('myk9-2402-test-secret', 'push_webhook_secret');
  END IF;
END;
$$;

-- Posts to page-operator naming one alert, from the pg_net queue.
CREATE FUNCTION pg_temp.page_posts(p_alert_id uuid) RETURNS integer
LANGUAGE sql AS $$
  SELECT count(*)::integer
  FROM net.http_request_queue q
  WHERE q.url LIKE '%/page-operator'
    AND convert_from(q.body, 'UTF8')::jsonb ->> 'alert_id' = p_alert_id::text
$$;

CREATE FUNCTION pg_temp.all_page_posts() RETURNS integer
LANGUAGE sql AS $$
  SELECT count(*)::integer FROM net.http_request_queue q WHERE q.url LIKE '%/page-operator'
$$;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_uid::text, 'role', 'authenticated')::text, true);
END;
$$;

-- People: A is a site admin with an account; B a site admin with no account; C a site
-- admin whose role expired; D an account holding another role. The people rows come
-- first: handle_new_user adopts a people row by email when its auth user is created.
INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES
  ('00000000-0000-0000-0000-00000024020a', 'Page', 'AdminA', 'myk9-2402-a@example.test', NULL),
  ('00000000-0000-0000-0000-00000024020b', 'Page', 'AdminB', 'myk9-2402-b@example.test', NULL),
  ('00000000-0000-0000-0000-00000024020c', 'Page', 'AdminC', 'myk9-2402-c@example.test', NULL),
  ('00000000-0000-0000-0000-00000024020d', 'Page', 'OtherD', 'myk9-2402-d@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-00000024021a', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2402-a@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-00000024021c', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2402-c@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-00000024021d', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2402-d@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

UPDATE public.people p
   SET auth_user_id = v.auth_user
  FROM (VALUES
    ('00000000-0000-0000-0000-00000024020a'::uuid, '00000000-0000-0000-0000-00000024021a'::uuid),
    ('00000000-0000-0000-0000-00000024020c'::uuid, '00000000-0000-0000-0000-00000024021c'::uuid),
    ('00000000-0000-0000-0000-00000024020d'::uuid, '00000000-0000-0000-0000-00000024021d'::uuid)
  ) AS v(person, auth_user)
 WHERE p.id = v.person;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, expires_at, auth_user_id)
SELECT v.person, roles.id, NULL::uuid, true, v.expires_at, v.auth_user
FROM public.roles
CROSS JOIN (VALUES
  ('00000000-0000-0000-0000-00000024020a'::uuid, NULL::timestamptz,
   '00000000-0000-0000-0000-00000024021a'::uuid),
  ('00000000-0000-0000-0000-00000024020b'::uuid, NULL::timestamptz, NULL::uuid),
  ('00000000-0000-0000-0000-00000024020c'::uuid, now() - interval '1 day',
   '00000000-0000-0000-0000-00000024021c'::uuid)
) AS v(person, expires_at, auth_user)
WHERE roles.name = 'site_admin';

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-00000024020d'::uuid, roles.id, NULL::uuid, true,
       '00000000-0000-0000-0000-00000024021d'::uuid
FROM public.roles
WHERE roles.name = 'exhibitor';

DO $$
DECLARE
  v_id uuid;
  v_before integer;
  v_state text;
  v_recipients uuid[];
  v_test_a uuid;
  v_test_c uuid;
  v_confirmed timestamptz;
  v_again timestamptz;
  v_seen integer;
BEGIN
  -- 1. CHECKs.
  BEGIN
    INSERT INTO public.operator_alerts (source, severity, title, urgent, page_state)
    VALUES ('myk9-2402-test', 'error', 'urgent without kind', true, 'pending');
    RAISE EXCEPTION 'FAIL MYK9-2402: an urgent row without page_kind was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state)
    VALUES ('myk9-2402-test', 'error', 'unknown kind', true, 'refund_html', 'pending');
    RAISE EXCEPTION 'FAIL MYK9-2402: a page_kind outside the allowlist was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind)
    VALUES ('myk9-2402-test', 'error', 'urgent without state', true, 'dispute');
    RAISE EXCEPTION 'FAIL MYK9-2402: an urgent row without page_state was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.operator_alerts (source, severity, title, page_state)
    VALUES ('myk9-2402-test', 'error', 'ordinary with state', 'pending');
    RAISE EXCEPTION 'FAIL MYK9-2402: an ordinary row with a page_state was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'PASS MYK9-2402 CHECKs refuse an urgent row without a kind or state';

  -- 2. The trigger posts for an open urgent row only.
  v_before := pg_temp.all_page_posts();
  INSERT INTO public.operator_alerts (source, severity, title, dedupe_key)
  VALUES ('myk9-2402-test', 'error', 'ordinary', 'myk9-2402-ordinary')
  RETURNING id INTO v_id;
  IF pg_temp.all_page_posts() <> v_before THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: an ordinary alert posted to page-operator';
  END IF;

  INSERT INTO public.operator_alerts (source, severity, title, dedupe_key, urgent, page_kind, page_state)
  VALUES ('myk9-2402-test', 'error', 'urgent', 'myk9-2402-urgent', true, 'dispute', 'pending')
  RETURNING id INTO v_id;
  IF pg_temp.page_posts(v_id) <> 1 OR pg_temp.all_page_posts() <> v_before + 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: an urgent alert posted % times (expected 1)', pg_temp.page_posts(v_id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM net.http_request_queue q
     WHERE q.url LIKE '%/page-operator'
       AND convert_from(q.body, 'UTF8')::jsonb = jsonb_build_object('alert_id', v_id, 'mode', 'page')
       AND q.headers ->> 'Authorization' LIKE 'Bearer %'
  ) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the page post does not carry { alert_id, mode } and the bearer secret';
  END IF;

  -- A dedupe hit aborts the insert, and with it the post.
  BEGIN
    INSERT INTO public.operator_alerts (source, severity, title, dedupe_key, urgent, page_kind, page_state)
    VALUES ('myk9-2402-test', 'error', 'urgent again', 'myk9-2402-urgent', true, 'dispute', 'pending');
    RAISE EXCEPTION 'FAIL MYK9-2402: a duplicate open urgent alert was inserted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF pg_temp.all_page_posts() <> v_before + 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a dedupe hit posted to page-operator';
  END IF;

  -- A row stored already resolved does not page.
  INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state, resolved_at)
  VALUES ('myk9-2402-test', 'error', 'closed', true, 'dispute', 'pending', now())
  RETURNING id INTO v_id;
  IF pg_temp.page_posts(v_id) <> 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a row stored resolved posted to page-operator';
  END IF;

  SELECT a.page_state INTO v_state FROM public.operator_alerts a WHERE a.dedupe_key = 'myk9-2402-urgent';
  IF v_state IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the urgent row is not pending after insert (%)', v_state;
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 the insert trigger pages open urgent rows only';

  -- 3. Recipients, as page-operator calls them.
  SET LOCAL ROLE service_role;
  -- coalesce: array_agg over no rows is NULL, and NOT (x = ANY (NULL)) is unknown, which
  -- would let an empty result pass. IS NOT TRUE fails on false and on unknown alike.
  SELECT coalesce(array_agg(r.auth_user_id), ARRAY[]::uuid[]) INTO v_recipients
    FROM public.operator_page_recipients() r;
  RESET ROLE;
  IF ('00000000-0000-0000-0000-00000024021a'::uuid = ANY (v_recipients)) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a site admin with an account is not a recipient (%)', v_recipients;
  END IF;
  IF '00000000-0000-0000-0000-00000024021c'::uuid = ANY (v_recipients)
     OR '00000000-0000-0000-0000-00000024021d'::uuid = ANY (v_recipients)
     OR EXISTS (SELECT 1 FROM unnest(v_recipients) u WHERE u IS NULL) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: recipients include an expired admin, another role or no account (%)', v_recipients;
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 recipients are current site admins with an account';

  -- 4. Grants.
  IF has_function_privilege('anon', 'public.operator_page_recipients()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.operator_page_recipients()', 'EXECUTE')
     OR has_function_privilege('anon', 'private.operator_page_recipients()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.operator_page_recipients()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.notify_operator_page()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.notify_operator_page()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a page function is executable by a client role';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.operator_page_recipients()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: service_role cannot execute operator_page_recipients';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.confirm_operator_page_test(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.confirm_operator_page_test(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: confirm_operator_page_test grants are wrong';
  END IF;
  IF has_table_privilege('anon', 'public.operator_page_tests', 'SELECT')
     OR has_table_privilege('anon', 'public.operator_page_tests', 'INSERT')
     OR has_table_privilege('authenticated', 'public.operator_page_tests', 'INSERT')
     OR has_table_privilege('authenticated', 'public.operator_page_tests', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.operator_page_tests', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a client role can write or anon can read operator_page_tests';
  END IF;

  -- The recipients RPC refuses an authenticated caller outright.
  PERFORM pg_temp.act_as('00000000-0000-0000-0000-00000024021a');
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM * FROM public.operator_page_recipients();
    RAISE EXCEPTION 'FAIL MYK9-2402: authenticated executed operator_page_recipients';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  RAISE NOTICE 'PASS MYK9-2402 page functions are service_role only';

  -- 5. Test confirmations. page-operator (service_role) records one test each for A and C.
  INSERT INTO public.operator_page_tests (user_id, accepted)
  VALUES ('00000000-0000-0000-0000-00000024021a', 1) RETURNING id INTO v_test_a;
  INSERT INTO public.operator_page_tests (user_id, accepted)
  VALUES ('00000000-0000-0000-0000-00000024021c', 1) RETURNING id INTO v_test_c;

  PERFORM pg_temp.act_as('00000000-0000-0000-0000-00000024021a');
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_seen FROM public.operator_page_tests;
  IF v_seen <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a site admin sees % test rows (expected only their own)', v_seen;
  END IF;
  BEGIN
    PERFORM public.confirm_operator_page_test(v_test_c);
    RAISE EXCEPTION 'FAIL MYK9-2402: a site admin confirmed someone else''s test';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  v_confirmed := public.confirm_operator_page_test(v_test_a);
  v_again := public.confirm_operator_page_test(v_test_a);
  RESET ROLE;
  IF v_confirmed IS NULL OR v_again IS DISTINCT FROM v_confirmed THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: confirmation not recorded once (% then %)', v_confirmed, v_again;
  END IF;
  IF (SELECT t.confirmed_at FROM public.operator_page_tests t WHERE t.id = v_test_c) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: another admin''s test was confirmed';
  END IF;

  -- C's site_admin role expired: not a site admin, so refused.
  PERFORM pg_temp.act_as('00000000-0000-0000-0000-00000024021c');
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.confirm_operator_page_test(v_test_c);
    RAISE EXCEPTION 'FAIL MYK9-2402: a caller who is not a site admin confirmed a test';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT count(*) INTO v_seen FROM public.operator_page_tests;
  RESET ROLE;
  IF v_seen <> 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a caller who is not a site admin read % test rows', v_seen;
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 test confirmations are own-only and site-admin-only';
END;
$$;

ROLLBACK;
