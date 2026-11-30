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
import { WAITING_FOR_YOU_HREF } from '@/pages/admin/WaitingForYouBlock';
import type { OperatorAlert } from './operatorAlertsTypes';

const REFUND_KEY_PREFIX = 'refund-request-';
// cron-process-payouts/approvalReminders.ts: awaitingApprovalDedupeKey().
const PAYOUT_REMINDER_SOURCE = 'cron-process-payouts';
const PAYOUT_REMINDER_KEY_PREFIX = 'payout-awaiting-approval-';
// stripe-webhook/payoutsDisabledNotice.ts: payoutsTurnedOffKeyPrefix(clubId).
const PAYOUTS_OFF_SOURCE = 'stripe-webhook';
const PAYOUTS_OFF_KEY = /^payouts-turned-off-(.+?)-evt_/;

/** The ids of the refund requests still in the open queue; null when the queue was not read. */
export type OpenRefundIds = ReadonlySet<string> | null;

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

export function isPayoutReminderAlert(alert: OperatorAlert): boolean {
  return (
    alert.source === PAYOUT_REMINDER_SOURCE &&
    (alert.dedupeKey?.startsWith(PAYOUT_REMINDER_KEY_PREFIX) ?? false)
  );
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

/**
 * The thing this alert is about, or null for an alert that has no thing to
 * open (it keeps the target it has today). `openRefundIds` is only read for a
 * refund alert: one whose request is known to be gone from the queue has
 * nothing left to open, so it is not sent to the block.
 */
export function alertOpener(
  alert: OperatorAlert,
  openRefundIds: OpenRefundIds
): AlertOpener | null {
  const refundId = refundRequestIdOf(alert);
  if (refundId) {
    if (openRefundIds && !openRefundIds.has(refundId)) return null;
    return { label: 'Open Waiting for you', target: routeTarget(WAITING_FOR_YOU_HREF) };
  }
  if (isPayoutReminderAlert(alert)) {
    return { label: 'Open Waiting for you', target: routeTarget(WAITING_FOR_YOU_HREF) };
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
 * queue, and while the queue could not be read (`openRefundIds` null): offering
 * Resolve on an alert about money we cannot see is the wrong default. One whose
 * request is known to be gone is a stale record and keeps Resolve.
 */
export function isLiveAlert(alert: OperatorAlert, openRefundIds: OpenRefundIds): boolean {
  if (alert.detail?.lifecycle === 'live') return true;
  if (isPayoutReminderAlert(alert)) return true;
  const refundId = refundRequestIdOf(alert);
  if (refundId) return openRefundIds === null || openRefundIds.has(refundId);
  return false;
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
  return refundId !== null && openRefundIds !== null && openRefundIds.has(refundId);
}

export function withoutCountedRefundAlerts(
  alerts: OperatorAlert[],
  openRefundIds: OpenRefundIds
): OperatorAlert[] {
  return alerts.filter(alert => !isRefundAlertCountedElsewhere(alert, openRefundIds));
}
