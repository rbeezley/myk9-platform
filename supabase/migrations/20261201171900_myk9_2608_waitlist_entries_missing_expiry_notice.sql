-- MYK9-2608: the waitlist expiry cron queues a missed exhibitor expiry notice on every run.
--
-- An offer that expired but whose 'expired' notification event was never queued is found here:
-- status 'expired', not a mail-in entry, and no 'expired' event for its CURRENT offer cycle
-- (waitlist_entries.offered_at). The missing event row is the durable record, so there is no
-- lookback: a notice keeps being retried until it is queued, however long ago the offer expired.
-- A re-offered entry has a new offered_at, so an old cycle's notice never hides a new one.
--
-- Service role only (the cron). The cap bounds one run's work; the rest is found next run.

CREATE OR REPLACE FUNCTION public.list_waitlist_entries_missing_expiry_notice(
  p_limit integer DEFAULT 500
)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT wl.id
  FROM public.waitlist_entries wl
  WHERE wl.status = 'expired'
    AND wl.offered_at IS NOT NULL
    AND wl.joined_via IS DISTINCT FROM 'mail_in'
    AND NOT EXISTS (
      SELECT 1
      FROM public.waitlist_notification_events e
      WHERE e.waitlist_entry_id = wl.id
        AND e.event_type = 'expired'
        AND e.offer_cycle_at = wl.offered_at
    )
  ORDER BY wl.updated_at, wl.id
  LIMIT greatest(1, least(p_limit, 1000));
$$;

REVOKE ALL ON FUNCTION public.list_waitlist_entries_missing_expiry_notice(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_waitlist_entries_missing_expiry_notice(integer)
  TO service_role;

COMMENT ON FUNCTION public.list_waitlist_entries_missing_expiry_notice(integer) IS
  'MYK9-2608: expired, non-mail-in waitlist entries with no expired notification event for their current offer cycle. Cron only.';
