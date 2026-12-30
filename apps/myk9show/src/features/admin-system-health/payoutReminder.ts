/**
 * The daily "payout waiting for your approval" alert and the one payout it is
 * about (MYK9-3745). Pure.
 *
 * The database resolves a reminder when its payout leaves awaiting_approval, but
 * not when the payout row is removed, so such a reminder stays open for good.
 * The screens read the reminder's payout and say so.
 *
 * INTENT: never write off an approval that may still be owed. A reminder is
 * stale only when a read taken after it was written answered for its payout.
 */
import { WAITING_FOR_YOU_ID } from './waitingForYouLink';
import type { OperatorAlert } from './operatorAlertsTypes';

// cron-process-payouts/approvalReminders.ts: awaitingApprovalDedupeKey().
const SOURCE = 'cron-process-payouts';
const KEY_PREFIX = 'payout-awaiting-approval-';

/** The query parameter that names the payout a link is about. */
export const PAYOUT_PARAM = 'payout';

/**
 * The statuses of the payouts asked about, and when they were read; null while
 * unknown (not read, failed or offline). An id in `asked` with no status has no
 * row.
 */
export type ReminderPayouts = {
  asked: ReadonlySet<string>;
  statuses: ReadonlyMap<string, string>;
  readAt: number;
} | null;

export function isPayoutReminderAlert(alert: OperatorAlert): boolean {
  return alert.source === SOURCE && (alert.dedupeKey?.startsWith(KEY_PREFIX) ?? false);
}

export function payoutIdOfReminder(alert: OperatorAlert): string | null {
  if (!isPayoutReminderAlert(alert)) return null;
  const id = alert.dedupeKey?.slice(KEY_PREFIX.length) ?? '';
  // Anything else would make the whole id filter unreadable.
  return /^[\w-]+$/.test(id) ? id : null;
}

export function payoutReminderHref(payoutId: string): string {
  return `/admin/payouts?${PAYOUT_PARAM}=${encodeURIComponent(payoutId)}#${WAITING_FOR_YOU_ID}`;
}

const NOT_WAITING: Record<string, string> = {
  pending: 'This payout is not waiting for approval yet.',
  approved: 'This payout is already approved.',
  held: 'This payout is on hold.',
  processing: 'This payout is being sent.',
  completed: 'This payout has already been paid.',
  failed: 'This payout attempt failed. A later run queues a new one if money is still owed.',
};

export const PAYOUT_GONE =
  'This payout record no longer exists, so there is nothing to approve for it.';

/** Why a payout with this status (undefined: no row) needs no approval; null if it does. */
export function payoutNotWaitingReason(status: string | undefined): string | null {
  if (status === undefined) return PAYOUT_GONE;
  return NOT_WAITING[status] ?? null;
}

/** Why this reminder needs no approval any more; null while it does or may. */
export function staleReminderReason(alert: OperatorAlert, payouts: ReminderPayouts): string | null {
  const id = payoutIdOfReminder(alert);
  if (!id || !payouts?.asked.has(id)) return null;
  // An unparseable createdAt compares false: unknown, so still live.
  if (!(Date.parse(alert.createdAt) <= payouts.readAt)) return null;
  return payoutNotWaitingReason(payouts.statuses.get(id));
}
