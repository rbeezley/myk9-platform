-- MYK9-2847: the daily "payout waiting for your approval" reminder also reaches every site
-- admin's phone, once a day per waiting payout, worded as a reminder (owner decision
-- 2026-11-28; split from MYK9-1960 after Codex found the re-arm design wrong in PR 4986).
--
-- The page goes through MYK9-2402's ordinary insert path, never by re-arming a row:
-- each day's page is its OWN urgent operator_alerts row, and the AFTER INSERT trigger
-- (trg_notify_operator_page) pages it once. The email reminder and its one board alert
-- per payout (MYK9-2182, source 'cron-process-payouts') are unchanged.
--
--   1. page_kind allowlist: add 'payout_waiting'.
--   2. operator_page_is_due(): a payout_waiting row gets no 30-minute "still open" page;
--      it is itself the reminder. Copied from 20261204174500_myk9_2603_reminder_retry_spacing.sql
--      (the latest definition); only the reminder branch gains the page_kind line.
--   3. operator_alerts_payout_waiting_page_key_idx: one row per page key for source
--      'payout-waiting-page', open OR resolved (the report_show_day_problem pattern). The
--      once-a-day rule itself is the 20-hour check in (4), under the payout row's lock; the
--      index is the backstop, and a conflicting insert is a no-op that pages nobody.
--   4. public.page_payout_waiting(p_payout_id): cron-process-payouts calls it after each
--      claimed reminder, whatever happened to the email. Under the payout row's lock:
--        payout not awaiting_approval              -> 'not_waiting', nothing stored
--        a page row for it created < 20 hours ago  -> 'already_paged' (a same-day re-run
--                                                     after a failed email, also across
--                                                     midnight UTC)
--        otherwise                                 -> resolves the payout's older page rows
--                                                     and inserts
--                                                     'payout-waiting-page-<payout>-<UTC time>'
--                                                     ('paged').
--      The 20 hours is the payout run's reminder interval (REMINDER_INTERVAL_HOURS), so every
--      reminder the run sends can page. The key carries the time, not the date: a date key
--      would refuse a reminder 20 hours later on the same UTC date.
--      service_role only.
--   5. show_payouts_approval_reminder(): leaving awaiting_approval also resolves the
--      payout's open page rows, so no retry pages after approve, hold or send.
--      Copied from 20261126034519_myk9_2182_payout_approval_reminders.sql (the latest
--      definition); only the second UPDATE is new.
--
-- Lock order matches the MYK9-2182 triggers: the show_payouts row first, then
-- operator_alerts.
--
-- Deploy order: push this migration BEFORE deploying cron-process-payouts and
-- page-operator. A cron-process-payouts without the RPC logs and counts a failed page and
-- the email reminder still goes out; a page-operator without the kind renders the generic
-- line.
--
-- Behavioral coverage (CI only): supabase/tests/myk9_2847_payout_waiting_page_test.sql
-- Rollback: drop page_payout_waiting() and the index, re-create the two functions from the
-- migrations named above, then resolve page_kind = 'payout_waiting' rows, set them
-- non-urgent, and restore the CHECK without the kind.

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Allowlist
-- -----------------------------------------------------------------------------
ALTER TABLE public.operator_alerts
  DROP CONSTRAINT IF EXISTS operator_alerts_page_kind_allowed;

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
-- 2. No 30-minute "still open" page for the daily payout reminder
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
-- 3. One row per page key, open or resolved
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX operator_alerts_payout_waiting_page_key_idx
  ON public.operator_alerts (dedupe_key)
  WHERE source = 'payout-waiting-page';

-- -----------------------------------------------------------------------------
-- 4. The daily page
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.page_payout_waiting(p_payout_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
  v_show_id uuid;
  v_show_name text;
  v_prefix text := 'payout-waiting-page-' || p_payout_id::text || '-';
  v_alert_id uuid;
BEGIN
  IF p_payout_id IS NULL THEN
    RETURN 'not_waiting';
  END IF;

  -- The payout row first (the MYK9-2182 triggers' order). NO KEY UPDATE serializes two
  -- calls for one payout, and each statement below reads what the other committed, so the
  -- 20-hour check cannot pass twice.
  SELECT sp.status, sp.show_id INTO v_status, v_show_id
    FROM public.show_payouts sp
   WHERE sp.id = p_payout_id
     FOR NO KEY UPDATE;

  IF v_status IS DISTINCT FROM 'awaiting_approval' THEN
    RETURN 'not_waiting';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.operator_alerts a
     WHERE a.source = 'payout-waiting-page'
       AND a.dedupe_key LIKE v_prefix || '%'
       AND a.created_at > now() - interval '20 hours'
  ) THEN
    RETURN 'already_paged';
  END IF;

  -- The last page row (20 hours or more old) stops retrying and leaves the board: this
  -- one replaces it.
  UPDATE public.operator_alerts a
     SET resolved_at = now()
   WHERE a.source = 'payout-waiting-page'
     AND a.dedupe_key LIKE v_prefix || '%'
     AND a.resolved_at IS NULL;

  SELECT s.name INTO v_show_name FROM public.shows s WHERE s.id = v_show_id;

  -- The insert trigger pages the new row; a taken key is a no-op and pages nobody.
  INSERT INTO public.operator_alerts (
    source, severity, title, detail, dedupe_key, urgent, page_kind, page_show_id, page_state
  )
  VALUES (
    'payout-waiting-page',
    'info',
    'Phone reminder: payout waiting for your approval: ' || coalesce(v_show_name, v_show_id::text),
    jsonb_build_object('payout_id', p_payout_id, 'show_id', v_show_id),
    v_prefix || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    true,
    'payout_waiting',
    v_show_id,
    'pending'
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_alert_id;

  RETURN CASE WHEN v_alert_id IS NULL THEN 'already_paged' ELSE 'paged' END;
END;
$$;

COMMENT ON FUNCTION public.page_payout_waiting(uuid) IS
  'MYK9-2847: page every site admin''s phone that a payout waits for approval, at most once per payout in 20 hours (one urgent operator_alerts row per page; the insert trigger pages it). Returns paged, already_paged or not_waiting. service_role only.';

-- Default privileges grant EXECUTE on new functions, so the client roles are revoked
-- explicitly.
REVOKE ALL ON FUNCTION public.page_payout_waiting(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.page_payout_waiting(uuid) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. Leaving awaiting_approval also resolves the payout's page rows
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.show_payouts_approval_reminder()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status = 'awaiting_approval' AND NEW.status <> 'awaiting_approval' THEN
    UPDATE public.operator_alerts a
       SET resolved_at = now(),
           resolved_by = auth.uid()
     WHERE a.source = 'cron-process-payouts'
       AND a.dedupe_key = 'payout-awaiting-approval-' || OLD.id::text
       AND a.resolved_at IS NULL;

    -- MYK9-2847: no page retry after the payout is approved, held or sent.
    UPDATE public.operator_alerts a
       SET resolved_at = now(),
           resolved_by = auth.uid()
     WHERE a.source = 'payout-waiting-page'
       AND a.dedupe_key LIKE 'payout-waiting-page-' || OLD.id::text || '-%'
       AND a.resolved_at IS NULL;
  END IF;

  IF NEW.status = 'awaiting_approval' AND OLD.status <> 'awaiting_approval' THEN
    NEW.approval_reminded_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.show_payouts_approval_reminder() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
