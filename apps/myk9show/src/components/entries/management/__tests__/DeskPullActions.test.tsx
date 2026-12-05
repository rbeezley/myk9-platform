import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PullReconciliationActions } from '../PullReconciliationActions';
import { QueryClient } from '@tanstack/react-query';
import { MOVED_UP_REFUND_NOTE, NOT_ON_FORM_YET } from '../DeskPullActions';

const recordEntryDeskRefund = vi.hoisted(() => vi.fn());
vi.mock('@/features/payments/recordEntryDeskRefund', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/payments/recordEntryDeskRefund')>()),
  recordEntryDeskRefund,
}));
const denyPullRefundDecision = vi.hoisted(() => vi.fn());
vi.mock('@/features/payments/denyPullRefundDecision', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/payments/denyPullRefundDecision')>()),
  denyPullRefundDecision,
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/services/pwa/refreshApp', () => ({ refreshApp: vi.fn() }));

// Rosie: a $30 class paid by check on her entry form, withdrawn In Season.
function rosie(overrides: Partial<EntryManagementEntry> = {}): EntryManagementEntry {
  return {
    id: 'rosie-1',
    registrationId: 'form-rosie',
    entryNumber: '#104',
    showId: 'show-1',
    dogId: 'dog-rosie',
    dogName: 'Rosie',
    ownerName: 'Ada Owner',
    ownerEmail: 'ada@example.test',
    handlerName: 'Ada Owner',
    classes: [
      {
        id: 'rosie-1',
        classId: 'class-1',
        name: 'Container Novice A',
        number: '1',
        fee: 30,
        handlerId: 'ada',
        status: EntryStatus.WITHDRAWN,
        checkInStatus: 'no-status',
      } as EntryManagementEntry['classes'][number],
    ],
    totalFee: 30,
    paidAmount: 30,
    entryStatus: EntryStatus.WITHDRAWN,
    rawEntryStatus: 'withdrawn',
    withdrawalReasonCode: 'in_season',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    rawPaymentStatus: 'paid',
    enrollmentPaymentStatus: PaymentStatus.PAID_BY_CHECK,
    paymentMethod: 'check',
    submittedAt: new Date('2026-01-01'),
    lastUpdated: new Date('2026-01-02'),
    refundDecision: null,
    ...overrides,
  };
}

function renderRow(entry: EntryManagementEntry) {
  const onResolved = vi.fn();
  const onOpenRefund = vi.fn();
  const view = render(
    <PullReconciliationActions entry={entry} onOpenRefund={onOpenRefund} onResolved={onResolved} />
  );
  return { ...view, onResolved, onOpenRefund };
}

describe('Pulls desk-paid row (MYK9-2736)', () => {
  beforeEach(() => {
    recordEntryDeskRefund.mockReset().mockResolvedValue(undefined);
    denyPullRefundDecision.mockReset().mockResolvedValue(undefined);
    toast.success.mockReset();
    toast.error.mockReset();
  });

  it('records a refund of exactly the class fee for this one class, with no Stripe call', async () => {
    const { user, onResolved, onOpenRefund } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    expect(screen.getByTestId('class-refund-amount')).toHaveTextContent('$30.00');
    await user.type(screen.getByLabelText(/Note/), 'Check 1042 mailed');
    await user.click(screen.getByRole('button', { name: 'Record refund' }));

    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(recordEntryDeskRefund).toHaveBeenCalledTimes(1);
    expect(recordEntryDeskRefund).toHaveBeenCalledWith({
      entryId: 'rosie-1',
      amount: 30,
      method: 'check',
      note: 'Check 1042 mailed',
    });
    // The card refund dialog (Stripe) is never opened from a desk row.
    expect(onOpenRefund).not.toHaveBeenCalled();
  });

  it('refreshes the form ledger after the refund is recorded', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    const { user, onResolved } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['show-payments'] });
    invalidate.mockRestore();
  });

  it('says why when the server refuses the refund', async () => {
    recordEntryDeskRefund.mockRejectedValue({
      code: '22023',
      hint: 'already_decided',
      message: 'x',
    });
    const { user, onResolved } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('"No refund" is already recorded for this class.')
    );
    expect(onResolved).not.toHaveBeenCalled();
  });

  it('records No refund with the typed reason', async () => {
    const { user, onResolved } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'No refund' }));
    await user.type(screen.getByLabelText('Why is there no refund?'), 'In Season after close.');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(denyPullRefundDecision).toHaveBeenCalledWith('rosie-1', 'In Season after close.');
    expect(recordEntryDeskRefund).not.toHaveBeenCalled();
  });

  it('shows the decision once recorded: refunded at the desk, or No refund', () => {
    const { unmount } = renderRow(
      rosie({ paymentStatus: PaymentStatus.REFUNDED, rawPaymentStatus: 'refunded' })
    );
    expect(screen.getByText('Refund recorded')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record refund' })).not.toBeInTheDocument();
    unmount();

    renderRow(rosie({ refundDecision: 'denied' }));
    expect(screen.getByText('No refund')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record refund' })).not.toBeInTheDocument();
  });

  it('keeps a sibling paid while its form shows a partial refund', () => {
    renderRow(rosie({ enrollmentPaymentStatus: PaymentStatus.PARTIAL_REFUND }));
    expect(screen.getByRole('button', { name: 'Record refund' })).toBeEnabled();
  });

  it('waits for saved decisions before offering either action', () => {
    renderRow(rosie({ refundDecisionUnknown: true }));
    expect(screen.getByRole('button', { name: 'Record refund' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'No refund' })).toBeDisabled();
    expect(screen.getByText('Waiting for saved refund decisions')).toBeInTheDocument();
  });

  it('waits for an entry form before offering either action', () => {
    renderRow(rosie({ registrationId: '' }));
    expect(screen.getByRole('button', { name: 'Record refund' })).toBeDisabled();
    expect(screen.getByText(NOT_ON_FORM_YET)).toBeInTheDocument();
  });

  it('offers neither action on a move-up, whose money is on the class it moved from', () => {
    renderRow(rosie({ movedFromEntryId: 'rosie-0' }));
    expect(screen.getByRole('button', { name: 'Record refund' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'No refund' })).toBeDisabled();
    expect(screen.getByText(MOVED_UP_REFUND_NOTE)).toBeInTheDocument();
  });

  it('offers nothing on an unpaid desk row', () => {
    renderRow(
      rosie({
        paymentStatus: PaymentStatus.PENDING,
        rawPaymentStatus: 'pending',
        enrollmentPaymentStatus: PaymentStatus.PENDING,
      })
    );
    expect(screen.queryByRole('button', { name: 'Record refund' })).not.toBeInTheDocument();
    expect(screen.getByText('No online payment')).toBeInTheDocument();
  });
});
