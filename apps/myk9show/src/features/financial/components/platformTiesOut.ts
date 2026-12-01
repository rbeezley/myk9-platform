// Whether the Payouts income card may say "Everything ties out" (MYK9-2538,
// plan-site-admin-money PR 3). The sentence is a claim about money across four
// sources, so it needs proof from all four: the reconciliation attention items,
// the open refund queue, the open money alerts and the orders still missing a
// processing fee. A source that was not read (loading, failed, offline, or
// cached rows shown while offline) is not an empty source: it withholds the
// all-clear and is named as unchecked. Pure, so every combination is tested
// without a database.
import {
  withoutCountedRefundAlerts,
  type OpenRefundIds,
} from '@/features/admin-system-health/alertDestination';
import { categorize } from '@/features/admin-overview/triageSelectors';
import {
  refundQueueKnownEmpty,
  type RefundQueueState,
} from '@/features/admin-system-health/refundRequestNames';
import type { OperatorAlert } from '@/features/admin-system-health/operatorAlertsTypes';

/** A source the card read, or did not. `null` means it could not be checked. */
export interface TiesOutSources {
  /** Reconciliation figures (attention items and missing fees come from one read). */
  reconciliation: {
    attentionCount: number;
    missingFeeOrderCount: number;
    /** False when the scan stopped early (`detailTruncated`): the counts are a minimum. */
    complete: boolean;
  } | null;
  refundQueue: RefundQueueState;
  /** Unresolved operator alerts, or null when that read is not trustworthy. */
  alerts: OperatorAlert[] | null;
  /**
   * The open refund request ids and when the queue was read, from
   * `openRefundIdsOf`. A refund alert whose request is in here is the refund
   * line already, so it is not also a money alert. Null: queue unknown.
   */
  openRefundIds: OpenRefundIds;
}

export type TiesOutSource = 'reconciliation' | 'scan' | 'refunds' | 'alerts' | 'fees';

export interface TiesOutOpenLine {
  source: TiesOutSource;
  text: string;
}

export type TiesOutVerdict =
  { kind: 'all-clear' } | { kind: 'not-clear'; open: TiesOutOpenLine[]; unchecked: string[] };

/**
 * The alerts query state, with the same rules as `refundQueueState`: rows never
 * read, a failed read, a paused fetch or a dropped connection is not a fact.
 */
export function alertsReadState(
  query: { data: OperatorAlert[] | undefined; error: unknown; fetchStatus?: string },
  online: boolean
): OperatorAlert[] | null {
  if (query.data === undefined || query.error || query.fetchStatus === 'paused' || !online) {
    return null;
  }
  return query.data;
}

/**
 * The open queue as ids plus read time, with the same rule as `useOpenRefundIds`:
 * a queue that is not ready or not fresh is unknown (null), and hides nothing.
 * `readAt` is React Query's `dataUpdatedAt`.
 */
export function openRefundIdsOf(queue: RefundQueueState, readAt: number): OpenRefundIds {
  if (queue.kind !== 'ready' || queue.stale !== null) return null;
  return { ids: new Set(queue.requests.map(request => request.id)), readAt };
}

/** Unresolved alerts the dashboard files under money, from the same text it reads. */
export function countMoneyAlerts(alerts: OperatorAlert[]): number {
  return alerts.filter(
    alert => !alert.resolvedAt && categorize(`${alert.source} ${alert.title}`) === 'money'
  ).length;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The sentence for the unchecked sources, or null when every source was read. */
export function uncheckedSentence(unchecked: string[]): string | null {
  if (unchecked.length === 0) return null;
  return `Could not check ${joinNames(unchecked)}, so this is not an all-clear.`;
}

export function deriveTiesOut({
  reconciliation,
  refundQueue,
  alerts,
  openRefundIds,
}: TiesOutSources): TiesOutVerdict {
  const open: TiesOutOpenLine[] = [];
  const unchecked: string[] = [];

  if (!reconciliation) {
    unchecked.push('the reconciliation figures');
  } else {
    if (!reconciliation.complete) {
      open.push({
        source: 'scan',
        text: 'The reconciliation scan was partial, so this is not an all-clear.',
      });
    }
    if (reconciliation.attentionCount > 0) {
      open.push({
        source: 'reconciliation',
        text: `${plural(reconciliation.attentionCount, 'reconciliation item needs', 'reconciliation items need')} attention.`,
      });
    }
    if (reconciliation.missingFeeOrderCount > 0) {
      open.push({
        source: 'fees',
        text: `${plural(reconciliation.missingFeeOrderCount, 'order is', 'orders are')} still missing a Stripe processing fee.`,
      });
    }
  }

  if (refundQueue.kind !== 'ready' || refundQueue.stale !== null) {
    unchecked.push('the refund queue');
  } else if (!refundQueueKnownEmpty(refundQueue)) {
    open.push({
      source: 'refunds',
      text: `${plural(refundQueue.requests.length, 'refund request is', 'refund requests are')} open.`,
    });
  }

  if (!alerts) {
    unchecked.push('money alerts');
  } else {
    const moneyAlerts = countMoneyAlerts(withoutCountedRefundAlerts(alerts, openRefundIds));
    if (moneyAlerts > 0) {
      open.push({
        source: 'alerts',
        text: `${plural(moneyAlerts, 'money alert is', 'money alerts are')} still open.`,
      });
    }
  }

  if (open.length === 0 && unchecked.length === 0) return { kind: 'all-clear' };
  return { kind: 'not-clear', open, unchecked };
}
