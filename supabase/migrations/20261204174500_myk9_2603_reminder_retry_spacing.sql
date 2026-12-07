-- MYK9-2603: space out reminder retries and record failed reminder attempts.
--
-- A reminder no device accepted used to release its lease with no result, so the row was
-- due again at once, and operator_pages_due() (oldest first, limit 50) could fill every
-- sweep with such rows and starve newer pages. Now every reminder claim records the
-- attempt (reminder_attempts, last_reminder_attempt_at); a reminder is due again only 10
-- minutes after its last attempt and stops after 5. reminded_at still means a device
-- accepted the reminder, never that one was tried.
--
-- Copied from 20261129051700_myk9_2402_operator_page_channel.sql (the latest definition
-- of both functions); only the reminder branch of the due rule and the claim's SET change.
-- New columns on an existing table keep its grants.

ALTER TABLE public.operator_alerts
  ADD COLUMN reminder_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN last_reminder_attempt_at timestamptz;

ALTER TABLE public.operator_alerts
  ADD CONSTRAINT operator_alerts_reminder_attempts_nonnegative CHECK (reminder_attempts >= 0);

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

-- A reminder claim records the attempt the way a page claim counts page_attempts.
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
         last_reminder_attempt_at = CASE WHEN p_mode = 'reminder' THEN now() ELSE a.last_reminder_attempt_at END
   WHERE a.id = p_alert_id
     AND (a.page_lease_until IS NULL OR a.page_lease_until < now())
     AND private.operator_page_is_due(a, p_mode)
  RETURNING a.page_lease_token, a.id, a.page_kind, a.page_show_id, a.page_state,
            a.page_attempts, a.page_detail, a.paged_at, a.reminded_at
$$;

COMMENT ON FUNCTION public.claim_operator_page(uuid, text) IS
  'MYK9-2402: lease one operator_alerts row for page-operator (mode page or reminder), for 60 seconds, only while it is due and unleased; counts the attempt (page_attempts, or reminder_attempts and last_reminder_attempt_at). service_role only.';

REVOKE ALL ON FUNCTION public.claim_operator_page(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_operator_page(uuid, text) TO service_role;
