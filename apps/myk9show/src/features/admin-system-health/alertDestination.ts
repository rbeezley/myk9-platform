/**
 * Where an operator alert leads, and whether it is about something still live
 * (MYK9-2538 PR 2a). Pure and derived: nothing here is stored, and a row the
 * writer shaped differently degrades to "one-off, keeps its old target" rather
 * than throwing.
 *
 * Live alert: about something still true right now (a refund waiting for a yes,
 * a payout waiting for approval, a club's payouts turned off). It shows no
 * Resolve; it shows a button that opens the thing, and it leaves the list when
 * the thing is settled. One-off alert: a record of something that happened; a
 * person reads it and presses Resolve.
 */
import { routeTarget, type RemediationTarget } from './remediationTarget';
import { WAITING_FOR_YOU_HREF } from './waitingForYouLink';
import {
  isPayoutReminderAlert,
  payoutIdOfReminder,
  payoutReminderHref,
  staleReminderReason,
  type ReminderPayouts,
} from './payoutReminder';
import type { OperatorAlert } from './operatorAlertsTypes';

const REFUND_KEY_PREFIX = 'refund-request-';
// stripe-webhook/payoutsDisabledNotice.ts: payoutsTurnedOffKeyPrefix(clubId).
const PAYOUTS_OFF_SOURCE = 'stripe-webhook';
const PAYOUTS_OFF_KEY = /^payouts-turned-off-(.+?)-evt_/;

/**
 * The ids of the refund requests in the open queue and when that queue was read
 * (ms, React Query's `dataUpdatedAt`); null when the queue is unknown (never
 * read, offline, or stale after a failed refetch). The read time matters: an
 * alert created after the last read can be about a request the queue has not
 * seen yet, so its absence from `ids` proves nothing.
 */
export type OpenRefundIds = { ids: ReadonlySet<string>; readAt: number } | null;

export interface AlertOpener {
  label: string;
  target: RemediationTarget;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** The refund request a refund alert is about, or null when it is not a refund alert. */
export function refundRequestIdOf(alert: OperatorAlert): string | null {
  const fromDetail = str(alert.detail?.refund_request_id);
  if (fromDetail) return fromDetail;
  const key = alert.dedupeKey;
  if (key?.startsWith(REFUND_KEY_PREFIX) && key.length > REFUND_KEY_PREFIX.length) {
    return key.slice(REFUND_KEY_PREFIX.length);
  }
  return null;
}

/** The club a "Stripe turned off payouts" alert is about, or null. */
export function payoutsOffClubIdOf(alert: OperatorAlert): string | null {
  const subject = alert.detail?.live_subject;
  if (subject && typeof subject === 'object') {
    const { kind, club_id: clubId } = subject as Record<string, unknown>;
    if (kind === 'club_payments' && str(clubId)) return clubId as string;
  }
  if (alert.source !== PAYOUTS_OFF_SOURCE) return null;
  return alert.dedupeKey?.match(PAYOUTS_OFF_KEY)?.[1] ?? null;
}

/** The queue was read after this alert was written and does not hold its request. */
function isRefundKnownGone(alert: OperatorAlert, refundId: string, open: OpenRefundIds): boolean {
  if (open === null || open.ids.has(refundId)) return false;
  // An unparseable createdAt compares false: unknown, so live.
  return Date.parse(alert.createdAt) <= open.readAt;
}

/**
 * The thing this alert is about, or null for an alert that has no thing to
 * open (it keeps the target it has today). `openRefundIds` is only read for a
 * refund alert: one whose request is known to be gone from the queue has
 * nothing left to open, so it is not sent to the block. A payout reminder opens
 * its own payout, and nothing once that payout is known to need no approval.
 */
export function alertOpener(
  alert: OperatorAlert,
  openRefundIds: OpenRefundIds,
  reminderPayouts: ReminderPayouts = null
): AlertOpener | null {
  const refundId = refundRequestIdOf(alert);
  if (refundId) {
    if (isRefundKnownGone(alert, refundId, openRefundIds)) return null;
    return { label: 'Open Waiting for you', target: routeTarget(WAITING_FOR_YOU_HREF) };
  }
  if (isPayoutReminderAlert(alert)) {
    if (staleReminderReason(alert, reminderPayouts)) return null;
    const payoutId = payoutIdOfReminder(alert);
    const href = payoutId ? payoutReminderHref(payoutId) : WAITING_FOR_YOU_HREF;
    return { label: 'Open this payout', target: routeTarget(href) };
  }
  const clubId = payoutsOffClubIdOf(alert);
  if (clubId) {
    return {
      label: 'Open club payments',
      target: routeTarget(`/clubs/${encodeURIComponent(clubId)}?tab=payments`),
    };
  }
  return null;
}

/**
 * Live or one-off. A refund alert is live while its request is in the open
 * queue, and while the queue is unknown (`openRefundIds` null) or has not been read since the
 * alert was written: offering Resolve on an alert about money we cannot see is
 * the wrong default. One whose request is known to be gone is a stale record
 * and keeps Resolve. A payout reminder is live until its payout is known to need
 * no approval. The refund branch decides first so a refund alert marked
 * `lifecycle: 'live'` still agrees with `alertOpener`.
 */
export function isLiveAlert(
  alert: OperatorAlert,
  openRefundIds: OpenRefundIds,
  reminderPayouts: ReminderPayouts = null
): boolean {
  const refundId = refundRequestIdOf(alert);
  if (refundId) return !isRefundKnownGone(alert, refundId, openRefundIds);
  if (isPayoutReminderAlert(alert)) return !staleReminderReason(alert, reminderPayouts);
  return alert.detail?.lifecycle === 'live';
}

/**
 * System health's alert list leaves out a refund alert whose request is in the
 * open queue: the "open refund requests" count stands for it, so it is one
 * item, not two. Nothing is hidden when the queue was not read.
 */
export function isRefundAlertCountedElsewhere(
  alert: OperatorAlert,
  openRefundIds: OpenRefundIds
): boolean {
  const refundId = refundRequestIdOf(alert);
  return refundId !== null && openRefundIds !== null && openRefundIds.ids.has(refundId);
}

export function withoutCountedRefundAlerts(
  alerts: OperatorAlert[],
  openRefundIds: OpenRefundIds
): OperatorAlert[] {
  return alerts.filter(alert => !isRefundAlertCountedElsewhere(alert, openRefundIds));
}

/** How many unresolved alerts `withoutCountedRefundAlerts` leaves out of System health's count. */
export function countedRefundAlertCount(
  alerts: OperatorAlert[],
  openRefundIds: OpenRefundIds
): number {
  return alerts.filter(
    alert => !alert.resolvedAt && isRefundAlertCountedElsewhere(alert, openRefundIds)
  ).length;
}
