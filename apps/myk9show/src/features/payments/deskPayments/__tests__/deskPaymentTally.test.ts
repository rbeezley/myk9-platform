import { describe, expect, it } from 'vitest';
import { emptyEntryRemovalCounts } from '@/features/payments/pullReconciliation';
import { summarizeCloseoutStatus } from '@/features/show-workbench/showCloseoutStatus';
import type { DevicePayment } from '../deskPaymentDevice';
import { deskPaymentTallyCount, tallyDeskPayments } from '../deskPaymentTally';

function payment(overrides: Partial<DevicePayment> = {}): DevicePayment {
  return {
    mutationId: 'm1',
    clientPaymentId: 'pay-1',
    enrollmentId: 'form-1',
    showId: 'show-1',
    ownerId: 'user-1',
    state: 'waiting',
    errorCode: undefined,
    error: undefined,
    amount: 25,
    method: 'cash',
    receivedOn: '2026-09-17',
    reference: null,
    ...overrides,
  };
}

describe('tallyDeskPayments (MYK9-2480)', () => {
  it("counts this show's payments by queue state, and other accounts' apart", () => {
    const tally = tallyDeskPayments(
      [
        payment(),
        payment({ mutationId: 'm2', amount: 10.1, state: 'stopped' }),
        payment({ mutationId: 'm3', amount: 0.2, state: 'refused' }),
        payment({ mutationId: 'm4', ownerId: 'user-2', amount: 99 }),
        payment({ mutationId: 'm5', showId: 'show-2', amount: 99 }),
        payment({ mutationId: 'm6', showId: undefined, amount: 99 }),
      ],
      'show-1',
      'user-1'
    );
    expect(tally).toEqual({ status: 'ready', waiting: 1, needsAction: 2, amount: 35.3, others: 1 });
    expect(deskPaymentTallyCount(tally)).toBe(4);
  });

  it("counts every payment as another account's when no one is signed in on the device", () => {
    expect(tallyDeskPayments([payment()], 'show-1', null)).toEqual({
      status: 'ready',
      waiting: 0,
      needsAction: 0,
      amount: 0,
      others: 1,
    });
  });

  it('has no count while loading or unreadable', () => {
    expect(deskPaymentTallyCount({ status: 'loading' })).toBeNull();
    expect(deskPaymentTallyCount({ status: 'unknown' })).toBeNull();
  });
});

describe('close step chip with payments saved on this device (MYK9-2480)', () => {
  const base = {
    reconNeedsReview: false,
    removals: emptyEntryRemovalCounts(),
    refundReviewCount: 0,
    hasEntries: true,
    incidents: { state: 'ready', reportableCount: 0 } as const,
  };

  it('never reads "Ready to close" while a payment is not confirmed or cannot be checked', () => {
    expect(summarizeCloseoutStatus({ ...base, deskPaymentsOnDevice: 2 })).toEqual({
      label: '2 payments not confirmed',
      color: 'amber',
    });
    expect(summarizeCloseoutStatus({ ...base, deskPaymentsOnDevice: 1 }).label).toBe(
      '1 payment not confirmed'
    );
    expect(summarizeCloseoutStatus({ ...base, deskPaymentsOnDevice: null })).toEqual({
      label: 'saved payments not checked',
      color: 'amber',
    });
    expect(summarizeCloseoutStatus({ ...base, deskPaymentsOnDevice: 0 }).label).toBe(
      'Ready to close'
    );
  });
});
