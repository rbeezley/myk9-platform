/**
 * Expiry-notice sweep (MYK9-2608).
 *
 * Expiring an offer and queueing the exhibitor's notice are two writes, so a
 * failure between them used to lose the notice: the next run no longer lists
 * an offer that is already expired, and the notification retry only sees
 * events that were queued. This sweep is the only place the cron queues an
 * 'expired' event. Every run it looks at offers that expired within the
 * lookback and queues a notice for each one whose current offer cycle has no
 * 'expired' event yet. The missing event row is the durable record, so nothing
 * extra is stored, and enqueue_waitlist_notification_event is idempotent per
 * (entry, offered_at, event type), so a repeat never doubles a notice.
 *
 * A re-offered entry has a new offered_at (a new cycle) and is 'offered'
 * again, so an old cycle's notice is never chased for it.
 */

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import {
  enqueueWaitlistEvent,
  type QueuedWaitlistEvent,
} from '../_shared/waitlistNotificationDispatch.ts';
import { EXPIRED_OFFERS_PAGE_SIZE } from './cronOutcome.ts';

/** How far back a missed notice is still chased. */
export const EXPIRY_NOTICE_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1_000;

export interface ExpiredEntryRow {
  id: string;
  offered_at: string | null;
  joined_via: string | null;
  waitlist_notification_events: Array<{ offer_cycle_at: string; event_type: string }> | null;
}

/** True when this expired entry still needs its notice queued for its current cycle. */
export function needsExpiryNotice(row: ExpiredEntryRow): boolean {
  if (row.joined_via === 'mail_in' || !row.offered_at) return false;
  const cycle = new Date(row.offered_at).getTime();
  return !(row.waitlist_notification_events ?? []).some(
    event => event.event_type === 'expired' && new Date(event.offer_cycle_at).getTime() === cycle
  );
}

async function findEntriesMissingNotice(
  supabase: Pick<SupabaseClient, 'from'>,
  nowMs: number,
  errors: string[]
): Promise<string[]> {
  const since = new Date(nowMs - EXPIRY_NOTICE_LOOKBACK_MS).toISOString();
  const ids: string[] = [];
  // Read every page up front: PostgREST caps a response at 1,000 rows.
  for (let from = 0; ; from += EXPIRED_OFFERS_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('waitlist_entries')
      .select(
        'id, offered_at, joined_via, waitlist_notification_events(offer_cycle_at, event_type)'
      )
      .eq('status', 'expired')
      .not('offered_at', 'is', null)
      .gte('offer_expires_at', since)
      .order('offer_expires_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + EXPIRED_OFFERS_PAGE_SIZE - 1);
    if (error) {
      errors.push(`Fetch expiry notices: ${error.message}`);
      return ids;
    }
    const page = (data ?? []) as unknown as ExpiredEntryRow[];
    ids.push(...page.filter(needsExpiryNotice).map(row => row.id));
    if (page.length < EXPIRED_OFFERS_PAGE_SIZE) return ids;
  }
}

/** Queues the missing notices and returns the events to deliver. Failures go to `errors`. */
export async function queueMissedExpiryNotices(
  supabase: SupabaseClient,
  nowMs: number,
  errors: string[]
): Promise<QueuedWaitlistEvent[]> {
  const queued: QueuedWaitlistEvent[] = [];
  for (const id of await findEntriesMissingNotice(supabase, nowMs, errors)) {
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
