-- MYK9-1960: urgent money alerts reach every site admin's phone through MYK9-2402's
-- channel. The dispute, failed payout and records mismatch kinds are already on the
-- page_kind allowlist; their writers mark them urgent (no SQL needed). This migration
-- adds the fourth kind the owner chose on 2026-11-28, the daily "payout waiting for your
-- approval" reminder (MYK9-1956 / MYK9-2182), which needs three database changes:
--
--   1. page_kind allowlist: add 'payout_waiting'.
--   2. operator_page_is_due(): a payout_waiting row gets no "still open" reminder page
--      30 minutes later. It is itself the reminder, and pages once a day (3).
--      Copied from 20261204174500_myk9_2603_reminder_retry_spacing.sql (the latest
--      definition); only the reminder branch gains the page_kind line.
--   3. operator_alerts_payout_approval_reminder(): the daily reminder refreshes the
--      payout's one open alert instead of inserting a second row, so the AFTER INSERT
--      page trigger never sees it. When the refreshing insert is urgent, no page is in
--      flight and none reached a device in the last 20 hours, the open row is re-armed
--      (pending, attempts 0, per-device outcomes and lease cleared) and queued for
--      page-operator, so each day's reminder pages once. The 20 hours is the payout
--      run's reminder interval: a same-day re-run (its email failed, so its claim was put
--      back) refreshes the text and pages nothing. If the queue call fails the
--      row stays pending and cron-health-check's sweep pages it. A non-urgent insert (the
--      function before this change) refreshes as before and pages nothing.
--      Copied from 20261126034519_myk9_2182_payout_approval_reminders.sql (the latest
--      definition); only the refresh branch changes.
--
-- Deploy order: push this migration BEFORE deploying cron-process-payouts. Until then
-- the new function's urgent payout_waiting insert fails the CHECK; alertAdmin still
-- emails, and the reminder pass counts it and retries next run.
--
-- Behavioral coverage (CI only): supabase/tests/myk9_1960_money_alert_pages_test.sql
-- Rollback: re-create the three objects from the migrations named above (after clearing
-- page_kind = 'payout_waiting' rows to non-urgent).

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Allowlist
-- -----------------------------------------------------------------------------
ALTER TABLE public.operator_alerts
  DROP CONSTRAINT operator_alerts_page_kind_allowed;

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
      'payout_waiting',
      'test'
    )
  );

-- -----------------------------------------------------------------------------
-- 2. No 30-minute reminder page for the daily payout reminder
-- -----------------------------------------------------------------------------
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
         a.page_kind IS DISTINCT FROM 'payout_waiting'
         AND a.page_state = 'paged'
         AND a.paged_at IS NOT NULL
         AND a.paged_at <= now() - interval '30 minutes'
         AND a.reminded_at IS NULL
         AND a.reminder_attempts < 5
         AND (
           a.last_reminder_attempt_at IS NULL
           OR a.last_reminder_attempt_at <= now() - interval '10 minutes'
         )
       ELSE false
     END
$$;

REVOKE ALL ON FUNCTION private.operator_page_is_due(public.operator_alerts, text)
  FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Each day's reminder pages once
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.operator_alerts_payout_approval_reminder()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_suffix text := substr(NEW.dedupe_key, length('payout-awaiting-approval-') + 1);
  v_status text;
  v_existing uuid;
  v_urgent boolean;
  v_page_state text;
  v_paged_at timestamptz;
BEGIN
  IF v_suffix !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NEW;
  END IF;

  -- Same lock order as the status trigger: the payout row first.
  SELECT sp.status INTO v_status
    FROM public.show_payouts sp
   WHERE sp.id = v_suffix::uuid
     FOR SHARE;

  IF v_status IS DISTINCT FROM 'awaiting_approval' THEN
    NEW.resolved_at := coalesce(NEW.resolved_at, now());
    RETURN NEW;
  END IF;

  SELECT a.id, a.urgent, a.page_state, a.paged_at
    INTO v_existing, v_urgent, v_page_state, v_paged_at
    FROM public.operator_alerts a
   WHERE a.source = NEW.source
     AND a.dedupe_key = NEW.dedupe_key
     AND a.resolved_at IS NULL
     FOR UPDATE;

  IF v_existing IS NOT NULL THEN
    -- MYK9-1960: today's reminder pages once. Re-armed only when no page is in flight and
    -- none reached a device in the last 20 hours (the payout run's reminder interval): a
    -- same-day re-run, after the reminder's email failed and its claim was put back,
    -- refreshes the text and pages nothing.
    IF NEW.urgent
       AND NOT (v_urgent AND v_page_state = 'pending')
       AND (v_paged_at IS NULL OR v_paged_at <= now() - interval '20 hours')
    THEN
      -- Clearing page_detail sends to every device again (a retry would skip the ones
      -- that took yesterday's page), and clearing the lease makes a late result write
      -- from an older attempt a no-op.
      UPDATE public.operator_alerts a
         SET title = NEW.title,
             detail = NEW.detail,
             severity = NEW.severity,
             urgent = true,
             page_kind = NEW.page_kind,
             page_show_id = NEW.page_show_id,
             page_state = 'pending',
             page_attempts = 0,
             paged_at = NULL,
             page_detail = NULL,
             page_lease_token = NULL,
             page_lease_until = NULL
       WHERE a.id = v_existing;

      BEGIN
        PERFORM private.enqueue_operator_page(v_existing);
      EXCEPTION WHEN OTHERS THEN
        -- The row stays pending; cron-health-check's sweep pages it.
        RAISE WARNING 'payout reminder could not queue the page for %: % (%)',
          v_existing, SQLERRM, SQLSTATE;
      END;
    ELSE
      UPDATE public.operator_alerts a
         SET title = NEW.title,
             detail = NEW.detail,
             severity = NEW.severity
       WHERE a.id = v_existing;
    END IF;
    RETURN NULL;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.operator_alerts_payout_approval_reminder() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
