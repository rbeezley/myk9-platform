-- MYK9-2402 (Codex round 2): delivery leases for the operator phone channel.
-- Migration: 20261129051700_myk9_2402_operator_page_channel.sql.
--
-- Covers:
--   1. The delivery lease: a second claim fails while a lease is live, a stale-token write
--      changes nothing, a released reminder stays due and the stamped one never is; the
--      due list is the due rule, oldest first, bounded; all of it service_role only.
--   2. claim_my_push_subscription still hands a shared browser's endpoint to the new
--      account whatever its host (the allowlist is page-operator's, at send time).
--   3. An enqueue error inside the trigger keeps the alert, pending and due for the sweep.
--
-- Rows are inserted as the migration owner. Urgent inserts fire the page trigger, which
-- only enqueues into net.http_request_queue (sent after COMMIT; this file rolls back).

BEGIN;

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

-- Two accounts sharing one browser.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-00000024031a', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2402-lease@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-00000024031b', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2402-lease-b@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

-- 1. Delivery leases, the due rule and the due list (Codex round 2), as page-operator and
--    cron-health-check call them: service_role.
DO $$
DECLARE
  v_id uuid;
  v_t1 uuid;
  v_t2 uuid;
  v_t3 uuid;
  v_attempts integer;
  v_written boolean;
  v_state text;
  v_token uuid;
  v_reminded timestamptz;
  v_old1 uuid;
  v_old2 uuid;
  v_old3 uuid;
  v_ids uuid[];
  v_n integer;
BEGIN
  INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state)
  VALUES ('myk9-2402-lease', 'error', 'lease', true, 'dispute', 'pending')
  RETURNING id INTO v_id;

  SET LOCAL ROLE service_role;

  -- A first worker claims; the attempt is counted.
  SELECT c.lease_token, c.page_attempts INTO v_t1, v_attempts
    FROM public.claim_operator_page(v_id, 'page') c;
  IF v_t1 IS NULL OR v_attempts <> 1 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the first claim got % (attempts %)', v_t1, v_attempts;
  END IF;

  -- A second worker cannot claim while the lease is live, for either mode, and the due
  -- list leaves the row out.
  IF EXISTS (SELECT 1 FROM public.claim_operator_page(v_id, 'page'))
     OR EXISTS (SELECT 1 FROM public.claim_operator_page(v_id, 'reminder')) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a second worker claimed a row under a live lease';
  END IF;
  IF EXISTS (SELECT 1 FROM public.operator_pages_due(200) d WHERE d.alert_id = v_id) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the due list includes a leased row';
  END IF;

  -- The first worker records a failed attempt with its token: the lease is cleared.
  v_written := public.finish_operator_page(v_id, v_t1, 'failed', NULL, NULL,
    '{"endpoints": {}, "last_error": "push service down"}'::jsonb);
  IF v_written IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the lease holder could not write its result';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.operator_pages_due(200) d WHERE d.alert_id = v_id AND d.mode = 'page') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a failed row with attempts left is not due';
  END IF;

  -- A second claim (t2) whose lease runs out; a third worker claims (t3).
  SELECT c.lease_token INTO v_t2 FROM public.claim_operator_page(v_id, 'page') c;
  RESET ROLE;
  UPDATE public.operator_alerts SET page_lease_until = now() - interval '1 second' WHERE id = v_id;
  SET LOCAL ROLE service_role;
  SELECT c.lease_token, c.page_attempts INTO v_t3, v_attempts
    FROM public.claim_operator_page(v_id, 'page') c;
  IF v_t2 IS NULL OR v_t3 IS NULL OR v_t3 = v_t2 OR v_attempts <> 3 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: an expired lease was not re-claimed (% then %, attempts %)', v_t2, v_t3, v_attempts;
  END IF;

  -- The late write with the stale token changes nothing.
  v_written := public.finish_operator_page(v_id, v_t2, 'paged', now(), NULL,
    '{"endpoints": {"stale": {"status": "accepted"}}}'::jsonb);
  SELECT a.page_state, a.page_lease_token INTO v_state, v_token
    FROM public.operator_alerts a WHERE a.id = v_id;
  IF v_written IS NOT FALSE OR v_state <> 'failed' OR v_token IS DISTINCT FROM v_t3 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a stale-token write changed the row (written %, state %, lease %)', v_written, v_state, v_token;
  END IF;
  IF public.finish_operator_page(v_id, NULL, 'paged') IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a write without a token was accepted';
  END IF;

  -- The current holder pages: a device still owed a retry keeps the row due.
  v_written := public.finish_operator_page(v_id, v_t3, 'paged', now() - interval '31 minutes', NULL,
    '{"endpoints": {"a": {"status": "accepted"}, "b": {"status": "retryable"}}}'::jsonb);
  IF v_written IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the current lease holder could not write';
  END IF;
  SELECT count(*) INTO v_n FROM public.operator_pages_due(200) d WHERE d.alert_id = v_id;
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a paged row owed a retry and a reminder is due % times (expected 2)', v_n;
  END IF;

  -- Nothing owed: no page retry; the reminder is still due.
  RESET ROLE;
  UPDATE public.operator_alerts
     SET page_detail = '{"endpoints": {"a": {"status": "accepted"}, "c": {"status": "rejected"}}}'::jsonb
   WHERE id = v_id;
  SET LOCAL ROLE service_role;
  IF EXISTS (SELECT 1 FROM public.claim_operator_page(v_id, 'page')) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a paged row with no device owed was claimed for a page';
  END IF;

  -- The reminder: a release with no result (a lookup failure) stays unstamped and does not
  -- count a page attempt.
  SELECT c.lease_token, c.page_attempts INTO v_t1, v_attempts
    FROM public.claim_operator_page(v_id, 'reminder') c;
  IF v_t1 IS NULL OR v_attempts <> 3 THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the reminder claim got % (attempts %)', v_t1, v_attempts;
  END IF;
  PERFORM public.finish_operator_page(v_id, v_t1);
  SELECT a.reminded_at, a.page_lease_token INTO v_reminded, v_token
    FROM public.operator_alerts a WHERE a.id = v_id;
  IF v_reminded IS NOT NULL OR v_token IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a released reminder was stamped or kept its lease (reminded %, lease %)', v_reminded, v_token;
  END IF;

  -- MYK9-2603: the failed attempt is recorded and spaces the retry out 10 minutes.
  IF (SELECT a.reminder_attempts FROM public.operator_alerts a WHERE a.id = v_id) <> 1
     OR (SELECT a.last_reminder_attempt_at FROM public.operator_alerts a WHERE a.id = v_id) IS NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-2603: the reminder attempt was not recorded';
  END IF;
  IF EXISTS (SELECT 1 FROM public.claim_operator_page(v_id, 'reminder'))
     OR EXISTS (SELECT 1 FROM public.operator_pages_due(200) d WHERE d.alert_id = v_id AND d.mode = 'reminder') THEN
    RAISE EXCEPTION 'FAIL MYK9-2603: a reminder tried just now is due again at once';
  END IF;
  RESET ROLE;
  UPDATE public.operator_alerts
     SET last_reminder_attempt_at = now() - interval '11 minutes' WHERE id = v_id;
  SET LOCAL ROLE service_role;
  IF NOT EXISTS (SELECT 1 FROM public.operator_pages_due(200) d WHERE d.alert_id = v_id AND d.mode = 'reminder') THEN
    RAISE EXCEPTION 'FAIL MYK9-2603: a reminder tried 11 minutes ago is not due';
  END IF;
  RESET ROLE;
  UPDATE public.operator_alerts SET reminder_attempts = 5 WHERE id = v_id;
  SET LOCAL ROLE service_role;
  IF EXISTS (SELECT 1 FROM public.operator_pages_due(200) d WHERE d.alert_id = v_id AND d.mode = 'reminder') THEN
    RAISE EXCEPTION 'FAIL MYK9-2603: a reminder out of attempts is still due';
  END IF;
  RESET ROLE;
  UPDATE public.operator_alerts SET reminder_attempts = 2 WHERE id = v_id;
  SET LOCAL ROLE service_role;

  -- The next sweep's reminder stamps reminded_at in its result write; then it is never due.
  SELECT c.lease_token INTO v_t2 FROM public.claim_operator_page(v_id, 'reminder') c;
  PERFORM public.finish_operator_page(v_id, v_t2, NULL, NULL, now(), NULL);
  IF (SELECT a.reminded_at FROM public.operator_alerts a WHERE a.id = v_id) IS NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the reminder write did not stamp reminded_at';
  END IF;
  -- Past the cooldown, so only reminded_at (not the spacing) keeps it from being due.
  RESET ROLE;
  UPDATE public.operator_alerts
     SET last_reminder_attempt_at = now() - interval '11 minutes' WHERE id = v_id;
  SET LOCAL ROLE service_role;
  IF EXISTS (SELECT 1 FROM public.claim_operator_page(v_id, 'reminder'))
     OR EXISTS (SELECT 1 FROM public.operator_pages_due(200) d WHERE d.alert_id = v_id) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a reminded row is still due';
  END IF;
  IF (SELECT a.page_state FROM public.operator_alerts a WHERE a.id = v_id) <> 'paged' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the reminder write changed page_state';
  END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS MYK9-2402 one lease per row; stale writes change nothing; one reminder';

  -- Out of attempts, resolved, and too-soon rows are never due; the list is oldest first
  -- and bounded.
  INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state, page_attempts, created_at, emailed_at)
  VALUES ('myk9-2402-due', 'error', 'exhausted', true, 'dispute', 'failed', 5, '2000-01-01', now());
  INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state, created_at, resolved_at)
  VALUES ('myk9-2402-due', 'error', 'resolved', true, 'dispute', 'pending', '2000-01-01', now());
  INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state, paged_at, created_at)
  VALUES ('myk9-2402-due', 'error', 'too soon', true, 'dispute', 'paged', now() - interval '10 minutes', '2000-01-01');
  INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state, created_at)
  VALUES ('myk9-2402-due', 'error', 'old 2', true, 'dispute', 'pending', '2000-01-03') RETURNING id INTO v_old2;
  INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state, created_at)
  VALUES ('myk9-2402-due', 'error', 'old 1', true, 'dispute', 'failed', '2000-01-02') RETURNING id INTO v_old1;
  INSERT INTO public.operator_alerts (source, severity, title, urgent, page_kind, page_state, created_at)
  VALUES ('myk9-2402-due', 'error', 'old 3', true, 'dispute', 'pending', '2000-01-04') RETURNING id INTO v_old3;

  SET LOCAL ROLE service_role;
  SELECT array_agg(d.alert_id) INTO v_ids FROM public.operator_pages_due(2) d;
  RESET ROLE;
  IF v_ids IS DISTINCT FROM ARRAY[v_old1, v_old2] THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: the due list is not the two oldest due rows (%)', v_ids;
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 the due list is the due rule, oldest first, bounded';

  -- Grants: service_role only.
  IF has_function_privilege('anon', 'public.claim_operator_page(uuid, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.claim_operator_page(uuid, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb, timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb, timestamptz)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.operator_pages_due(integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.operator_pages_due(integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.operator_page_is_due(public.operator_alerts, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.operator_page_is_due(public.operator_alerts, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.enqueue_operator_page(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.enqueue_operator_page(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a lease or due function is executable by a client role';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.claim_operator_page(uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb, timestamptz)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.operator_pages_due(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: service_role cannot execute a lease or due function';
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 lease and due functions are service_role only';
END;
$$;

-- 2. Handover is not gated by the send-time allowlist: a shared browser's endpoint moves
--    to the new account whatever its host, so the old account stops receiving its pushes.
--    page-operator, not claim_my_push_subscription, refuses to send to such an endpoint.
DO $$
BEGIN
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
  VALUES ('00000000-0000-0000-0000-00000024031a', 'https://push.example.test/myk9-2402-shared', 'old-key', 'old-auth');

  PERFORM pg_temp.act_as('00000000-0000-0000-0000-00000024031b');
  SET LOCAL ROLE authenticated;
  PERFORM public.claim_my_push_subscription('https://push.example.test/myk9-2402-shared', 'new-key', 'new-auth');
  RESET ROLE;

  IF NOT EXISTS (
    SELECT 1 FROM public.push_subscriptions
     WHERE endpoint = 'https://push.example.test/myk9-2402-shared'
       AND user_id = '00000000-0000-0000-0000-00000024031b'
       AND p256dh = 'new-key'
  ) OR EXISTS (
    SELECT 1 FROM public.push_subscriptions
     WHERE endpoint = 'https://push.example.test/myk9-2402-shared'
       AND user_id = '00000000-0000-0000-0000-00000024031a'
  ) THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a non-allowlisted endpoint was not handed over to the new account';
  END IF;
  RAISE NOTICE 'PASS MYK9-2402 a shared browser endpoint is handed over whatever its host';
END;
$$;

-- 3. The trigger never rolls back the alert. private.enqueue_operator_page is replaced, for
--    this transaction only, by one whose enqueue raises the way a failing net.http_post
--    does (the pg_net functions belong to supabase_admin, so the test cannot replace them).
CREATE OR REPLACE FUNCTION private.enqueue_operator_page(p_alert_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'could not enqueue the request for %', p_alert_id USING ERRCODE = '53200';
END;
$$;

DO $$
DECLARE
  v_id uuid;
  v_before integer;
  v_state text;
BEGIN
  v_before := pg_temp.all_page_posts();
  INSERT INTO public.operator_alerts (source, severity, title, dedupe_key, urgent, page_kind, page_state)
  VALUES ('myk9-2402-enqueue', 'error', 'enqueue fails', 'myk9-2402-enqueue', true, 'support_ticket', 'pending')
  RETURNING id INTO v_id;

  SELECT a.page_state INTO v_state FROM public.operator_alerts a WHERE a.id = v_id;
  IF v_state IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: an enqueue error lost the alert or its pending state (%)', v_state;
  END IF;
  IF pg_temp.all_page_posts() <> v_before THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: a failed enqueue still posted';
  END IF;

  SET LOCAL ROLE service_role;
  IF NOT EXISTS (SELECT 1 FROM public.operator_pages_due(200) d WHERE d.alert_id = v_id AND d.mode = 'page') THEN
    RAISE EXCEPTION 'FAIL MYK9-2402: an alert whose enqueue failed is not due for the sweep';
  END IF;
  RESET ROLE;
  RAISE NOTICE 'PASS MYK9-2402 an enqueue error keeps the alert, pending, for the sweep';
END;
$$;

ROLLBACK;
