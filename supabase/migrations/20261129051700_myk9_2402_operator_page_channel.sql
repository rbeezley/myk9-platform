-- MYK9-2402 (PR1): the phone channel for urgent operator alerts.
--
-- Plan: docs/plan-operator-phone-alerts.md ("Details settled in review" binds this file).
--
-- Urgency is a property of the operator_alerts row, and one worker delivers it:
--   1. operator_alerts gains the page columns. An urgent row names a page_kind from an
--      allowlist (the worker renders lock-screen text from page_kind and a verified show
--      only, never from the title or detail, which can hold payment HTML) and carries a
--      page_state from insert on. A non-urgent row has no page_state.
--   2. trg_notify_operator_page: AFTER INSERT of an open urgent row, post the row id to the
--      root edge function page-operator, the same way trg_notify_support_message posts to
--      push-trigger-support-message (Vault edge_function_base_url + push_webhook_secret).
--      A dedupe hit (23505) aborts the insert, so it never pages; a row a BEFORE INSERT
--      trigger stores already resolved does not page either.
--   3. private.operator_page_recipients(): every site admin with an account, the same rule
--      push-trigger-support-message's recipients.ts applies. private is not exposed through
--      PostgREST, so page-operator reaches it through public.operator_page_recipients(),
--      which only service_role may execute.
--   4. operator_page_tests: one row per "Send a test alert to my phone" press. The test
--      push opens /admin/health?confirmTest=<id>; confirm_operator_page_test() records
--      that the person opened it. "Last confirmed on a device" reads confirmed_at only,
--      never the send count.
--
-- Retries and the one reminder are cron-health-check's job (operator_pages_due(), then
-- page-operator per row; no schedule here). Every delivery holds a lease (section 2b).
-- claim_my_push_subscription() accepts only the browser push services (section 5).
--
-- Required Vault secrets (both already exist for the support-message trigger):
--   edge_function_base_url   e.g. https://<ref>.supabase.co/functions/v1
--   push_webhook_secret      matches the Edge Function secret PUSH_WEBHOOK_SECRET

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS supabase_vault WITH SCHEMA vault;

-- -----------------------------------------------------------------------------
-- 1. Page columns on operator_alerts
-- -----------------------------------------------------------------------------
ALTER TABLE public.operator_alerts
  ADD COLUMN urgent boolean NOT NULL DEFAULT false,
  ADD COLUMN page_kind text,
  -- No foreign key: hard_delete_show refuses to run while any FK it has not reviewed
  -- points at shows (stripe_ledger_fks_restrict_test F527.6), and a page needs no
  -- referential guarantee. page-operator reads the name only of a show that still exists.
  ADD COLUMN page_show_id uuid,
  ADD COLUMN page_state text,
  ADD COLUMN page_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN paged_at timestamptz,
  ADD COLUMN reminded_at timestamptz,
  ADD COLUMN page_detail jsonb,
  ADD COLUMN page_lease_token uuid,
  ADD COLUMN page_lease_until timestamptz;

ALTER TABLE public.operator_alerts
  ADD CONSTRAINT operator_alerts_page_kind_allowed CHECK (
    page_kind IS NULL OR page_kind IN (
      'dispute',
      'payout_failed',
      'money_mismatch',
      'ringside_conflicts',
      'score_stuck',
      'short_download',
      'support_ticket',
      'test'
    )
  ),
  ADD CONSTRAINT operator_alerts_urgent_needs_page_kind CHECK (
    NOT urgent OR page_kind IS NOT NULL
  ),
  ADD CONSTRAINT operator_alerts_page_state_matches_urgent CHECK (
    -- IS NOT NULL first: a bare IN over NULL is unknown, and a CHECK lets unknown pass.
    (urgent AND page_state IS NOT NULL AND page_state IN ('pending', 'paged', 'no_device', 'failed'))
    OR (NOT urgent AND page_state IS NULL)
  ),
  ADD CONSTRAINT operator_alerts_page_attempts_nonnegative CHECK (page_attempts >= 0);

COMMENT ON COLUMN public.operator_alerts.urgent IS
  'MYK9-2402: page every site admin''s devices for this row (page-operator). Set by the writer; alertAdmin only sets columns.';
COMMENT ON COLUMN public.operator_alerts.page_kind IS
  'MYK9-2402: allowlisted kind the lock-screen text is rendered from. Required when urgent.';
COMMENT ON COLUMN public.operator_alerts.page_show_id IS
  'MYK9-2402: a show the writer verified; its name is the only other text on the lock screen.';
COMMENT ON COLUMN public.operator_alerts.page_state IS
  'MYK9-2402: pending, paged (any device accepted), no_device or failed. NULL when not urgent.';
COMMENT ON COLUMN public.operator_alerts.page_detail IS
  'MYK9-2402: per-endpoint outcomes (endpoints keyed by a hash, never the URL) and counts, written by page-operator.';
COMMENT ON COLUMN public.operator_alerts.page_lease_token IS
  'MYK9-2402: the delivery lease page-operator holds while it sends (claim_operator_page); result writes must match it (finish_operator_page).';
COMMENT ON COLUMN public.operator_alerts.page_lease_until IS
  'MYK9-2402: when the delivery lease lapses; another worker may claim the row after this.';

-- operator_pages_due() and claim_operator_page(): open urgent rows only.
CREATE INDEX operator_alerts_open_urgent_idx
  ON public.operator_alerts (created_at)
  WHERE urgent AND resolved_at IS NULL;

-- -----------------------------------------------------------------------------
-- 2. AFTER INSERT trigger: post an open urgent row to page-operator
-- -----------------------------------------------------------------------------
-- private.enqueue_operator_page does the Vault read and the pg_net enqueue. The trigger
-- calls it inside its own exception block: whatever goes wrong there (a Vault error, a
-- pg_net enqueue error) is logged and the alert row is kept, still `pending`, for
-- cron-health-check's next sweep. A page must never cost the alert itself.
CREATE OR REPLACE FUNCTION private.enqueue_operator_page(p_alert_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  edge_function_base_url text;
  webhook_secret text;
BEGIN
  SELECT decrypted_secret
  INTO edge_function_base_url
  FROM vault.decrypted_secrets
  WHERE name = 'edge_function_base_url';

  SELECT decrypted_secret
  INTO webhook_secret
  FROM vault.decrypted_secrets
  WHERE name = 'push_webhook_secret';

  IF nullif(edge_function_base_url, '') IS NULL
    OR nullif(webhook_secret, '') IS NULL
  THEN
    -- The row stays pending; cron-health-check retries it.
    RAISE NOTICE 'notify_operator_page skipped because edge function config is not set';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := edge_function_base_url || '/page-operator',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || webhook_secret
    ),
    body := jsonb_build_object(
      'alert_id', p_alert_id,
      'mode', 'page'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION private.enqueue_operator_page(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_operator_page()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  BEGIN
    PERFORM private.enqueue_operator_page(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    -- The row stays pending; cron-health-check retries it.
    RAISE WARNING 'notify_operator_page could not queue the page for %: % (%)',
      NEW.id, SQLERRM, SQLSTATE;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_operator_page() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_operator_page ON public.operator_alerts;
CREATE TRIGGER trg_notify_operator_page
  AFTER INSERT ON public.operator_alerts
  FOR EACH ROW
  WHEN (NEW.urgent AND NEW.resolved_at IS NULL)
  EXECUTE FUNCTION public.notify_operator_page();

-- -----------------------------------------------------------------------------
-- 2b. Delivery leases: one worker per row at a time
-- -----------------------------------------------------------------------------
-- The insert trigger's call and every cron-health-check sweep (several health jobs can
-- overlap) reach page-operator for the same row. Before it sends, page-operator claims the
-- row with claim_operator_page(), which sets page_lease_token and page_lease_until only
-- while no live lease is held and the row is due. Every result write goes through
-- finish_operator_page(), which matches the token and clears the lease: a worker whose
-- lease expired and was claimed again writes nothing. A worker that dies just lets its
-- lease run out, and the next sweep claims the row.
--
-- Due, in one place (the claim and the sweep's due list both use it):
--   page      open, urgent, fewer than 5 attempts, and pending or failed, or paged with an
--             endpoint still owed a retry (page_detail.endpoints.*.status = 'retryable').
--   reminder  open, urgent, paged at least 30 minutes ago, not yet reminded.
CREATE OR REPLACE FUNCTION private.operator_page_is_due(a public.operator_alerts, p_mode text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT a.urgent
     AND a.resolved_at IS NULL
     AND CASE p_mode
       WHEN 'page' THEN
         a.page_attempts < 5
         AND (
           a.page_state IN ('pending', 'failed')
           OR (
             a.page_state = 'paged'
             AND jsonb_path_exists(
               coalesce(a.page_detail, '{}'::jsonb),
               '$.endpoints.* ? (@.status == "retryable")'
             )
           )
         )
       WHEN 'reminder' THEN
         a.page_state = 'paged'
         AND a.paged_at IS NOT NULL
         AND a.paged_at <= now() - interval '30 minutes'
         AND a.reminded_at IS NULL
       ELSE false
     END
$$;

REVOKE ALL ON FUNCTION private.operator_page_is_due(public.operator_alerts, text)
  FROM PUBLIC, anon, authenticated;

-- Claim one row for one mode. Returns the row as page-operator needs it plus the lease
-- token, or no row when it is not due or another worker holds a live lease. A page claim
-- counts the attempt.
CREATE OR REPLACE FUNCTION public.claim_operator_page(p_alert_id uuid, p_mode text)
RETURNS TABLE (
  lease_token uuid,
  id uuid,
  page_kind text,
  page_show_id uuid,
  page_state text,
  page_attempts integer,
  page_detail jsonb,
  paged_at timestamptz,
  reminded_at timestamptz
)
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.operator_alerts a
     SET page_lease_token = gen_random_uuid(),
         page_lease_until = now() + interval '60 seconds',
         page_attempts = a.page_attempts + CASE WHEN p_mode = 'page' THEN 1 ELSE 0 END
   WHERE a.id = p_alert_id
     AND (a.page_lease_until IS NULL OR a.page_lease_until < now())
     AND private.operator_page_is_due(a, p_mode)
  RETURNING a.page_lease_token, a.id, a.page_kind, a.page_show_id, a.page_state,
            a.page_attempts, a.page_detail, a.paged_at, a.reminded_at
$$;

COMMENT ON FUNCTION public.claim_operator_page(uuid, text) IS
  'MYK9-2402: lease one operator_alerts row for page-operator (mode page or reminder), for 60 seconds, only while it is due and unleased. service_role only.';

REVOKE ALL ON FUNCTION public.claim_operator_page(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_operator_page(uuid, text) TO service_role;

-- Write a claimed row's result and clear its lease, only while the token still matches.
-- A NULL argument leaves that column as it is; paged_at and reminded_at are set once.
-- Returns false when the lease was lost (expired and claimed again), and nothing changed.
CREATE OR REPLACE FUNCTION public.finish_operator_page(
  p_alert_id uuid,
  p_lease_token uuid,
  p_page_state text DEFAULT NULL,
  p_paged_at timestamptz DEFAULT NULL,
  p_reminded_at timestamptz DEFAULT NULL,
  p_page_detail jsonb DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_lease_token IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.operator_alerts a
     SET page_state = coalesce(p_page_state, a.page_state),
         paged_at = coalesce(a.paged_at, p_paged_at),
         reminded_at = coalesce(a.reminded_at, p_reminded_at),
         page_detail = coalesce(p_page_detail, a.page_detail),
         page_lease_token = NULL,
         page_lease_until = NULL
   WHERE a.id = p_alert_id
     AND a.page_lease_token = p_lease_token;

  RETURN FOUND;
END;
$$;

COMMENT ON FUNCTION public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb) IS
  'MYK9-2402: page-operator''s result write for a leased operator_alerts row; matches the lease token and clears the lease. service_role only.';

REVOKE ALL ON FUNCTION public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb)
  TO service_role;

-- cron-health-check's sweep: the due work, oldest first, in one bounded batch. Rows that
-- are settled (reminded, out of attempts) never fill the batch, because the due rule runs
-- here, not over a page of open rows in the client.
CREATE OR REPLACE FUNCTION public.operator_pages_due(p_limit integer DEFAULT 50)
RETURNS TABLE (alert_id uuid, mode text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT a.id, m.mode
    FROM public.operator_alerts a
    CROSS JOIN (VALUES ('page'), ('reminder')) AS m(mode)
   WHERE a.urgent
     AND a.resolved_at IS NULL
     AND (a.page_lease_until IS NULL OR a.page_lease_until < now())
     AND private.operator_page_is_due(a, m.mode)
   ORDER BY a.created_at, a.id, m.mode
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

COMMENT ON FUNCTION public.operator_pages_due(integer) IS
  'MYK9-2402: open urgent operator_alerts rows due a page retry or the reminder, oldest first, unleased only. service_role only.';

REVOKE ALL ON FUNCTION public.operator_pages_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operator_pages_due(integer) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Recipients: every site admin with an account
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.operator_page_recipients()
RETURNS TABLE (auth_user_id uuid)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT DISTINCT p.auth_user_id
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    JOIN public.people p ON p.id = ur.user_id
   WHERE r.name = 'site_admin'
     AND ur.is_active = true
     AND (ur.expires_at IS NULL OR ur.expires_at > now())
     AND p.auth_user_id IS NOT NULL
$$;

REVOKE ALL ON FUNCTION private.operator_page_recipients() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.operator_page_recipients()
RETURNS TABLE (auth_user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT r.auth_user_id FROM private.operator_page_recipients() r
$$;

COMMENT ON FUNCTION public.operator_page_recipients() IS
  'MYK9-2402: auth user ids page-operator pushes to. service_role only.';

-- Default privileges grant EXECUTE on new functions, so the client roles are revoked
-- explicitly.
REVOKE ALL ON FUNCTION public.operator_page_recipients() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operator_page_recipients() TO service_role;

-- -----------------------------------------------------------------------------
-- 4. Test alert confirmations
-- -----------------------------------------------------------------------------
CREATE TABLE public.operator_page_tests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sent_at      timestamptz NOT NULL DEFAULT now(),
  accepted     integer NOT NULL DEFAULT 0 CHECK (accepted >= 0),
  failed       integer NOT NULL DEFAULT 0 CHECK (failed >= 0),
  confirmed_at timestamptz
);

COMMENT ON TABLE public.operator_page_tests IS
  'MYK9-2402: one row per test alert a site admin sent to their own devices. confirmed_at is set only when the push link was opened (confirm_operator_page_test).';

CREATE INDEX operator_page_tests_user_confirmed_idx
  ON public.operator_page_tests (user_id, confirmed_at DESC);

ALTER TABLE public.operator_page_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_page_tests FORCE ROW LEVEL SECURITY;

-- anon: nothing. authenticated: read own rows while a site admin; writes only through
-- confirm_operator_page_test(). service_role (page-operator): insert and update the counts.
REVOKE ALL ON TABLE public.operator_page_tests FROM anon, authenticated;
GRANT SELECT ON TABLE public.operator_page_tests TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.operator_page_tests TO service_role;

CREATE POLICY operator_page_tests_select_own ON public.operator_page_tests
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.is_site_admin()));

CREATE OR REPLACE FUNCTION public.confirm_operator_page_test(p_test_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_confirmed_at timestamptz;
BEGIN
  IF NOT (SELECT public.is_site_admin()) THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  -- Idempotent: opening the same link twice keeps the first confirmation.
  UPDATE public.operator_page_tests
     SET confirmed_at = coalesce(confirmed_at, now())
   WHERE id = p_test_id
     AND user_id = auth.uid()
  RETURNING confirmed_at INTO v_confirmed_at;

  IF v_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Test alert not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_confirmed_at;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_operator_page_test(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_operator_page_test(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Push endpoints: browser push services only
-- -----------------------------------------------------------------------------
-- page-operator makes a server-side request to every stored endpoint, so an endpoint is
-- accepted only at the push services browsers use (https, a known host, no userinfo).
-- The same list is in supabase/functions/page-operator/pushEndpointAllowlist.ts, which
-- checks every endpoint again before a send.
CREATE OR REPLACE FUNCTION private.is_allowed_push_endpoint(p_endpoint text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  WITH parsed AS (
    SELECT substring(lower(coalesce(p_endpoint, '')) FROM '^https://([a-z0-9.-]+)(?::[0-9]+)?(?:[/?#]|$)') AS host
  )
  SELECT coalesce(
    host = 'fcm.googleapis.com'
      OR host = 'web.push.apple.com'
      OR host LIKE '%_.push.apple.com'
      OR host LIKE '%_.push.services.mozilla.com'
      OR host LIKE '%_.notify.windows.com',
    false
  )
  FROM parsed
$$;

REVOKE ALL ON FUNCTION private.is_allowed_push_endpoint(text) FROM PUBLIC, anon, authenticated;

-- Body as in 20261105031700 (MYK9-1701), plus the allowlist check.
CREATE OR REPLACE FUNCTION public.claim_my_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Sign in to turn on push notifications' USING ERRCODE = '42501';
  END IF;

  IF coalesce(btrim(p_endpoint), '') = '' OR coalesce(btrim(p_p256dh), '') = '' OR coalesce(btrim(p_auth), '') = '' THEN
    RAISE EXCEPTION 'endpoint, p256dh and auth are required' USING ERRCODE = '22023';
  END IF;

  IF NOT private.is_allowed_push_endpoint(p_endpoint) THEN
    RAISE EXCEPTION 'This browser''s push service is not supported' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth)
  VALUES (v_uid, p_endpoint, p_p256dh, p_auth)
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, license_key = NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_my_push_subscription(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_my_push_subscription(text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.claim_my_push_subscription(text, text, text) TO authenticated;

COMMENT ON FUNCTION public.claim_my_push_subscription(text, text, text) IS
  'MYK9-1701: assigns the presented push endpoint to the caller, taking it from a previous account on a shared device. The endpoint is the capability: only the browser holding the subscription knows it. Caller-only (auth.uid()), non-anonymous. MYK9-2402: only https endpoints at the browser push services are accepted.';

NOTIFY pgrst, 'reload schema';

COMMIT;
