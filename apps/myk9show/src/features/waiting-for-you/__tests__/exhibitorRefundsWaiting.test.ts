import { describe, expect, it } from 'vitest';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PaymentStatus } from '@/types/show-registration-types';
import { findExhibitorRefundsWaiting } from '../refundsToDecide';

function entry(id: string, overrides: Record<string, unknown>): EntryManagementEntry {
  return {
    id,
    rawEntryStatus: 'scratched',
    rawPaymentStatus: 'paid',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    paymentMethod: 'online',
    withdrawalReasonCode: null,
    refundAmount: null,
    refundedAt: null,
    refundDecision: null,
    ...overrides,
  } as unknown as EntryManagementEntry;
}

// MYK9-3831: the report's refunds waiting are the Pulls list's pulls and coded withdrawals.
describe('findExhibitorRefundsWaiting', () => {
  it('takes card and desk pulls and coded withdrawals that are undecided', () => {
    const { byEntryId, unknown } = findExhibitorRefundsWaiting([
      entry('card-pull', {}),
      entry('desk-judge', {
        rawEntryStatus: 'withdrawn',
        withdrawalReasonCode: 'judge_change',
        paymentMethod: 'check',
      }),
    ]);

    expect([...byEntryId.keys()]).toEqual(['card-pull', 'desk-judge']);
    expect(byEntryId.get('card-pull')).toEqual({ reasonCode: null });
    expect(byEntryId.get('desk-judge')).toEqual({ reasonCode: 'judge_change' });
    expect(unknown).toBe(0);
  });

  it('leaves out a withdrawal with no reason code, a no-show and anything decided or unpaid', () => {
    const { byEntryId, unknown } = findExhibitorRefundsWaiting([
      entry('no-code', { rawEntryStatus: 'withdrawn' }),
      entry('absent', { rawEntryStatus: 'absent' }),
      entry('denied', { refundDecision: 'denied' }),
      entry('refunded', { refundAmount: 30 }),
      entry('unpaid', { rawPaymentStatus: 'pending' }),
      entry('entered', { rawEntryStatus: 'confirmed' }),
    ]);

    expect(byEntryId.size).toBe(0);
    expect(unknown).toBe(0);
  });

  it('counts a pull whose saved decision did not load as unknown, not as waiting', () => {
    const { byEntryId, unknown } = findExhibitorRefundsWaiting([
      entry('card', { refundDecisionUnknown: true }),
      entry('desk', { paymentMethod: 'cash', refundDecisionUnknown: true }),
    ]);

    expect(byEntryId.size).toBe(0);
    expect(unknown).toBe(2);
  });
});
