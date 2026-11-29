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
-- Retries and the one reminder are cron-health-check's job (it calls page-operator); this
-- migration adds no schedule.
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
  ADD COLUMN page_detail jsonb;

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

-- cron-health-check's sweep: open urgent rows only.
CREATE INDEX operator_alerts_open_urgent_idx
  ON public.operator_alerts (created_at)
  WHERE urgent AND resolved_at IS NULL;

-- -----------------------------------------------------------------------------
-- 2. AFTER INSERT trigger: post an open urgent row to page-operator
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_operator_page()
RETURNS trigger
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
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := edge_function_base_url || '/page-operator',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || webhook_secret
    ),
    body := jsonb_build_object(
      'alert_id', NEW.id,
      'mode', 'page'
    )
  );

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

NOTIFY pgrst, 'reload schema';

COMMIT;
