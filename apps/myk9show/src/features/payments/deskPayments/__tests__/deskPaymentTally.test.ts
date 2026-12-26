import { describe, expect, it } from 'vitest';
import { emptyEntryRemovalCounts } from '@/features/payments/pullReconciliation';
import { summarizeCloseoutStatus } from '@/features/show-workbench/showCloseoutStatus';
import { buildCloseoutReadiness } from '@/features/show-workbench/showCloseOutShow';
import { buildFinishList } from '@/features/show-closeout/finishList';
import { calculateResultsRowsLeft } from '@/features/show-closeout/fromResultsRows';
import type { DevicePayment } from '../deskPaymentDevice';
import { deskPaymentTallyCount, tallyDeskPayments } from '../deskPaymentTally';

function payment(overrides: Partial<DevicePayment> = {}): DevicePayment {
  return {
    mutationId: 'm1',
    clientPaymentId: 'pay-1',
    enrollmentId: 'form-1',
    entryId: undefined,
    entryNotSaved: false,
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

  it('counts a payment held behind an unsaved late entry as needing attention (MYK9-2481)', () => {
    expect(tallyDeskPayments([payment({ entryNotSaved: true })], 'show-1', 'user-1')).toEqual({
      status: 'ready',
      waiting: 0,
      needsAction: 1,
      amount: 25,
      others: 0,
    });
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

describe('closing the show with payments saved on this device (MYK9-2480)', () => {
  const CLEAN = {
    classes: [
      { id: 'class-1', trialId: 'trial-1', status: 'in_progress', entryCount: 1, scoredCount: 1 },
    ],
    trials: [{ id: 'trial-1', status: 'in_progress' }],
    entries: [],
    incidents: { reportableCount: 0, urgentCount: 0 },
    submissions: [{ status: 'sent' }],
  };

  it('lists them as a concern and records them on the close note', () => {
    const readiness = buildCloseoutReadiness({ ...CLEAN, deskPayments: 2 });
    expect(readiness.concernItems).toEqual([
      {
        kind: 'desk-payments',
        text: '2 payments saved on this device are not confirmed. See Payments saved on this device on Close the show.',
      },
    ]);
    expect(readiness.openLines).toEqual([{ key: 'desk-payments', count: 2 }]);
  });

  it('says it could not read them, never that none are left', () => {
    const readiness = buildCloseoutReadiness({ ...CLEAN, deskPayments: null });
    expect(readiness.hasConcerns).toBe(true);
    expect(readiness.openLines).toEqual([{ key: 'desk-payments', count: null }]);
  });

  it('raises nothing when none are saved, or when the caller does not look', () => {
    expect(buildCloseoutReadiness({ ...CLEAN, deskPayments: 0 }).hasConcerns).toBe(false);
    expect(buildCloseoutReadiness(CLEAN).hasConcerns).toBe(false);
  });
});

describe('Finish the show: payments saved on this device (MYK9-2480)', () => {
  const item = (deskPayments: number | null | undefined) =>
    buildFinishList(
      'show-1',
      calculateResultsRowsLeft([], [], { submissions: null, deskPayments })
    ).find(line => line.key === 'desk-payments');

  it('lists them, linked to Close the show', () => {
    expect(item(2)).toMatchObject({
      state: 'open',
      label: '2 payments saved on this device are not confirmed',
      href: '/shows/show-1/results?step=close',
    });
  });

  it('says so when the device cannot be read, and lists nothing when none are saved', () => {
    expect(item(null)).toMatchObject({ state: 'unknown' });
    expect(item(0)).toBeUndefined();
    expect(item(undefined)).toBeUndefined();
  });
});
