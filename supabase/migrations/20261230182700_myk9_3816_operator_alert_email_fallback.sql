-- MYK9-3816: an urgent operator alert that no phone received is emailed instead.
--
-- operator_alerts gains emailed_at (someone was emailed about this alert: the writer, or
-- page-operator's fallback), email_attempts and last_email_attempt_at. The writers stamp
-- emailed_at after a real send; page-operator's new 'email' mode covers the rest, through
-- the same lease and sweep as pages and reminders.
--
-- Two due rules change (private.operator_page_is_due, copied from
-- 20261207051300_myk9_2847_payout_waiting_page.sql, the latest definition):
--   email  open, urgent, not emailed, and the phone page is over without reaching anyone
--          (no_device, or failed/pending after the last attempt). Not before the row is
--          3 minutes old, so a writer that emails it has stamped it first. Up to 5 tries,
--          10 minutes apart.
--   page   a no_device row is due again once a site admin has a device set up.
--
-- New columns on an existing table keep its grants.
--
-- Deploy order: push this migration BEFORE deploying page-operator and the writers.
-- Behavioral coverage (CI only): supabase/tests/myk9_3816_operator_alert_email_test.sql

BEGIN;

ALTER TABLE public.operator_alerts
  ADD COLUMN emailed_at timestamptz,
  ADD COLUMN email_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN last_email_attempt_at timestamptz;

ALTER TABLE public.operator_alerts
  ADD CONSTRAINT operator_alerts_email_attempts_nonnegative CHECK (email_attempts >= 0);

COMMENT ON COLUMN public.operator_alerts.emailed_at IS
  'MYK9-3816: when an email about this urgent alert went out (its writer''s, or page-operator''s fallback). NULL: none known.';

-- Rows that exist now were emailed by their writer (alertAdmin, the payout reminder or the
-- support email). Device problem reports are the writer with no email, so theirs stay NULL.
UPDATE public.operator_alerts
   SET emailed_at = created_at
 WHERE urgent AND source <> 'report_show_day_problem';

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
           OR (
             a.page_state = 'no_device'
             AND EXISTS (
               SELECT 1
                 FROM public.push_subscriptions s
                 JOIN private.operator_page_recipients() r ON r.auth_user_id = s.user_id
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
       WHEN 'email' THEN
         a.emailed_at IS NULL
         AND a.email_attempts < 5
         AND a.created_at <= now() - interval '3 minutes'
         AND (
           a.page_state = 'no_device'
           OR (a.page_state IN ('pending', 'failed') AND a.page_attempts >= 5)
         )
         AND (
           a.last_email_attempt_at IS NULL
           OR a.last_email_attempt_at <= now() - interval '10 minutes'
         )
       ELSE false
     END
$$;

REVOKE ALL ON FUNCTION private.operator_page_is_due(public.operator_alerts, text)
  FROM PUBLIC, anon, authenticated;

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
         page_attempts = a.page_attempts + CASE WHEN p_mode = 'page' THEN 1 ELSE 0 END,
         reminder_attempts = a.reminder_attempts + CASE WHEN p_mode = 'reminder' THEN 1 ELSE 0 END,
         last_reminder_attempt_at = CASE WHEN p_mode = 'reminder' THEN now() ELSE a.last_reminder_attempt_at END,
         email_attempts = a.email_attempts + CASE WHEN p_mode = 'email' THEN 1 ELSE 0 END,
         last_email_attempt_at = CASE WHEN p_mode = 'email' THEN now() ELSE a.last_email_attempt_at END
   WHERE a.id = p_alert_id
     AND (a.page_lease_until IS NULL OR a.page_lease_until < now())
     AND private.operator_page_is_due(a, p_mode)
  RETURNING a.page_lease_token, a.id, a.page_kind, a.page_show_id, a.page_state,
            a.page_attempts, a.page_detail, a.paged_at, a.reminded_at
$$;

REVOKE ALL ON FUNCTION public.claim_operator_page(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_operator_page(uuid, text) TO service_role;

-- A new argument is a new signature: drop the old one so there is exactly one function.
-- The default keeps a not-yet-redeployed page-operator's six-argument call working.
DROP FUNCTION public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb);

CREATE FUNCTION public.finish_operator_page(
  p_alert_id uuid,
  p_lease_token uuid,
  p_page_state text DEFAULT NULL,
  p_paged_at timestamptz DEFAULT NULL,
  p_reminded_at timestamptz DEFAULT NULL,
  p_page_detail jsonb DEFAULT NULL,
  p_emailed_at timestamptz DEFAULT NULL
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
         emailed_at = coalesce(a.emailed_at, p_emailed_at),
         page_lease_token = NULL,
         page_lease_until = NULL
   WHERE a.id = p_alert_id
     AND a.page_lease_token = p_lease_token;

  RETURN FOUND;
END;
$$;

COMMENT ON FUNCTION public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb, timestamptz) IS
  'MYK9-2402: page-operator''s result write for a leased operator_alerts row; matches the lease token and clears the lease. service_role only.';

REVOKE ALL ON FUNCTION public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_operator_page(uuid, uuid, text, timestamptz, timestamptz, jsonb, timestamptz)
  TO service_role;

CREATE OR REPLACE FUNCTION public.operator_pages_due(p_limit integer DEFAULT 50)
RETURNS TABLE (alert_id uuid, mode text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT a.id, m.mode
    FROM public.operator_alerts a
    CROSS JOIN (VALUES ('page'), ('reminder'), ('email')) AS m(mode)
   WHERE a.urgent
     AND a.resolved_at IS NULL
     AND (a.page_lease_until IS NULL OR a.page_lease_until < now())
     AND private.operator_page_is_due(a, m.mode)
   ORDER BY a.created_at, a.id, m.mode
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

REVOKE ALL ON FUNCTION public.operator_pages_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.operator_pages_due(integer) TO service_role;

-- /admin/health: how many devices an urgent alert would reach right now. A count only,
-- because push_subscriptions is readable by its owner alone.
CREATE FUNCTION public.operator_page_device_count()
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT public.is_site_admin()) THEN
    RAISE EXCEPTION 'Permission denied' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT count(*)::integer
      FROM public.push_subscriptions s
      JOIN private.operator_page_recipients() r ON r.auth_user_id = s.user_id
  );
END;
$$;

COMMENT ON FUNCTION public.operator_page_device_count() IS
  'MYK9-3816: devices set up across every active site admin. Site admins only.';

REVOKE ALL ON FUNCTION public.operator_page_device_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.operator_page_device_count() TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
