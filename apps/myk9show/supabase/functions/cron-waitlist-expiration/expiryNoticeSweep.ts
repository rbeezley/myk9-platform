/**
 * Expiry-notice sweep (MYK9-2608).
 *
 * Expiring an offer and queueing the exhibitor's notice are two writes, so a
 * failure between them used to lose the notice: the next run no longer lists
 * an offer that is already expired, and the notification retry only sees
 * events that were queued. This sweep is the only place the cron queues an
 * 'expired' event. Every run, list_waitlist_entries_missing_expiry_notice
 * names each expired, non-mail-in offer that has no 'expired' event for its
 * current offer cycle, with no lookback, and a notice is queued for each. The
 * missing event row is the durable record, so nothing extra is stored, and
 * enqueue_waitlist_notification_event is idempotent per (entry, offered_at,
 * event type), so a repeat never doubles a notice.
 *
 * The function caps one run's work; the rest is found on the next run, which
 * retries every notice until it is queued. A re-offered entry has a new
 * offered_at (a new cycle), so an old cycle's notice never hides a new one.
 */

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import {
  enqueueWaitlistEvent,
  type QueuedWaitlistEvent,
} from '../_shared/waitlistNotificationDispatch.ts';

/** Most notices queued in one run. */
export const EXPIRY_NOTICE_BATCH = 500;

/** Queues the missing notices and returns the events to deliver. Failures go to `errors`. */
export async function queueMissedExpiryNotices(
  supabase: SupabaseClient,
  errors: string[]
): Promise<QueuedWaitlistEvent[]> {
  const { data, error } = await supabase.rpc('list_waitlist_entries_missing_expiry_notice', {
    p_limit: EXPIRY_NOTICE_BATCH,
  });
  if (error) {
    errors.push(`Fetch expiry notices: ${error.message}`);
    return [];
  }

  const queued: QueuedWaitlistEvent[] = [];
  for (const id of (data as string[] | null) ?? []) {
    try {
      const notice = await enqueueWaitlistEvent({
        supabase,
        waitlistEntryId: id,
        eventType: 'expired',
      });
      if (notice) queued.push(notice);
      else errors.push(`Expiry notice ${id}: enqueue failed`);
    } catch (err) {
      errors.push(`Expiry notice ${id}: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }
  return queued;
}
