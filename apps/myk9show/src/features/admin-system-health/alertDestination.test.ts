import { describe, it, expect } from 'vitest';
import {
  alertOpener,
  isLiveAlert,
  isRefundAlertCountedElsewhere,
  withoutCountedRefundAlerts,
  type OpenRefundIds,
} from './alertDestination';
import { verdictHeadline } from './checkHistorySelectors';
import { summarizeAlerts } from './operatorAlertsSelectors';
import type { OperatorAlert } from './operatorAlertsTypes';

const CREATED = Date.parse('2026-11-27T12:00:00.000Z');
const BEFORE = new Date(CREATED - 60_000).getTime();
const AFTER = new Date(CREATED + 60_000).getTime();

function refundAlert(over: Partial<OperatorAlert> = {}): OperatorAlert {
  return {
    id: 'a1',
    createdAt: new Date(CREATED).toISOString(),
    source: 'stripe-webhook',
    severity: 'error',
    title: 'Refund awaiting approval',
    detail: { refund_request_id: 'rr-1' },
    dedupeKey: 'refund-request-rr-1',
    resolvedAt: null,
    resolvedBy: null,
    ...over,
  };
}

const queue = (ids: string[], readAt: number): OpenRefundIds => ({ ids: new Set(ids), readAt });

describe('a refund alert and the queue read time', () => {
  it('an alert newer than the last queue read is live though its id is not in the queue', () => {
    const open = queue([], BEFORE);
    expect(isLiveAlert(refundAlert(), open)).toBe(true);
    expect(alertOpener(refundAlert(), open)?.target.href).toBe('/admin/payouts#waiting-for-you');
    expect(isRefundAlertCountedElsewhere(refundAlert(), open)).toBe(false);
  });

  it('an alert older than the read whose id is absent is one-off, and stays listed', () => {
    const open = queue([], AFTER);
    expect(isLiveAlert(refundAlert(), open)).toBe(false);
    expect(alertOpener(refundAlert(), open)).toBeNull();
    expect(withoutCountedRefundAlerts([refundAlert()], open)).toHaveLength(1);
  });

  it('an alert whose id is in the queue is live and counted elsewhere', () => {
    const open = queue(['rr-1'], AFTER);
    expect(isLiveAlert(refundAlert(), open)).toBe(true);
    expect(withoutCountedRefundAlerts([refundAlert()], open)).toHaveLength(0);
  });

  it('an unread queue (null) leaves the alert live and listed', () => {
    expect(isLiveAlert(refundAlert(), null)).toBe(true);
    expect(withoutCountedRefundAlerts([refundAlert()], null)).toHaveLength(1);
  });

  it('the refund branch decides before the lifecycle flag: live but known gone is not live', () => {
    const alert = refundAlert({ detail: { refund_request_id: 'rr-1', lifecycle: 'live' } });
    expect(isLiveAlert(alert, queue([], AFTER))).toBe(false);
    expect(alertOpener(alert, queue([], AFTER))).toBeNull();
  });

  it('a lifecycle live alert that is not about a refund stays live', () => {
    const alert = refundAlert({ detail: { lifecycle: 'live' }, dedupeKey: null });
    expect(isLiveAlert(alert, queue([], AFTER))).toBe(true);
  });
});

describe('the verdict with a waiting refund', () => {
  const checks = { failing: 0, unverified: 0, passing: 6, total: 6 };
  const headlineFor = (open: OpenRefundIds) => {
    const listed = withoutCountedRefundAlerts([refundAlert()], open);
    return verdictHeadline(
      checks,
      false,
      false,
      summarizeAlerts(listed),
      open ? open.ids.size : null
    );
  };

  it('a known open refund withholds the all-clear though its alert is not listed', () => {
    expect(headlineFor(queue(['rr-1'], AFTER))).toBe(
      'Nothing is failing, but 1 refund is waiting for your approval'
    );
  });

  it('an unknown queue lists the alert, which withholds the all-clear itself', () => {
    expect(headlineFor(null)).toBe('Nothing is failing, but 1 alert needs review');
  });
});
