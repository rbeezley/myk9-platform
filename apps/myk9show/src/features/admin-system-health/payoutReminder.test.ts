import { describe, it, expect } from 'vitest';
import { PAYOUT_GONE, staleReminderReason, type ReminderPayouts } from './payoutReminder';
import type { OperatorAlert } from './operatorAlertsTypes';

const WRITTEN = '2026-12-26T02:00:00Z';

const reminder = (over: Partial<OperatorAlert> = {}): OperatorAlert => ({
  id: 'a1',
  createdAt: WRITTEN,
  source: 'cron-process-payouts',
  severity: 'warn',
  title: 'Payout waiting for your approval: Spring Show',
  detail: null,
  dedupeKey: 'payout-awaiting-approval-p1',
  resolvedAt: null,
  resolvedBy: null,
  ...over,
});

const read = (status?: string, readAt = Date.parse(WRITTEN) + 1000): ReminderPayouts => ({
  asked: new Set(['p1']),
  statuses: new Map(status ? [['p1', status]] : []),
  readAt,
});

describe('staleReminderReason', () => {
  it('is stale when a later read finds no payout record', () => {
    expect(staleReminderReason(reminder(), read())).toBe(PAYOUT_GONE);
  });

  it('is stale when the payout no longer waits', () => {
    expect(staleReminderReason(reminder(), read('completed'))).toBe(
      'This payout has already been paid.'
    );
  });

  it('is never stale while the payout waits or the answer is not known', () => {
    expect(staleReminderReason(reminder(), read('awaiting_approval'))).toBeNull();
    expect(staleReminderReason(reminder(), read('something_new'))).toBeNull();
    expect(staleReminderReason(reminder(), null)).toBeNull();
    // Read before the reminder was written.
    expect(staleReminderReason(reminder(), read(undefined, 0))).toBeNull();
    // A read that never asked about this payout.
    expect(
      staleReminderReason(reminder({ dedupeKey: 'payout-awaiting-approval-p2' }), read())
    ).toBeNull();
  });
});
