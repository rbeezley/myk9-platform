import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PullReconciliationActions } from '../PullReconciliationActions';
import { DESK_PAID_NOTE, MOVED_UP_NOTE, REFUNDED_ON_FORM } from '../DeskPullActions';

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
        status: EntryStatus.CANCELLED,
        checkInStatus: 'no-status',
      } as EntryManagementEntry['classes'][number],
    ],
    totalFee: 30,
    paidAmount: 30,
    entryStatus: EntryStatus.CANCELLED,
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

async function saveNoRefund(user: ReturnType<typeof renderRow>['user'], reason: string) {
  await user.click(screen.getByRole('button', { name: 'No refund' }));
  await user.type(screen.getByLabelText('Why is there no refund?'), reason);
  await user.click(screen.getByRole('button', { name: 'Save' }));
}

describe('Pulls desk-paid row (MYK9-2736)', () => {
  beforeEach(() => {
    denyPullRefundDecision.mockReset().mockResolvedValue(undefined);
    toast.success.mockReset();
    toast.error.mockReset();
  });

  it('records No refund with the typed reason, and offers no money action', async () => {
    const { user, onResolved, onOpenRefund } = renderRow(rosie());
    expect(screen.getByText(DESK_PAID_NOTE)).toBeInTheDocument();
    expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual(['No refund']);

    await saveNoRefund(user, 'In Season after close.');

    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(denyPullRefundDecision).toHaveBeenCalledTimes(1);
    expect(denyPullRefundDecision).toHaveBeenCalledWith('rosie-1', 'In Season after close.');
    expect(toast.success).toHaveBeenCalledWith('No refund recorded');
    // The card refund dialog (Stripe) is never opened from a desk row.
    expect(onOpenRefund).not.toHaveBeenCalled();
  });

  it('cannot save without a reason', async () => {
    const { user } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'No refund' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(screen.getByLabelText('Why is there no refund?'), '   ');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('keeps the row open and says try again when saving fails', async () => {
    denyPullRefundDecision.mockRejectedValue({ code: '22023', message: 'x' });
    const { user, onResolved } = renderRow(rosie());
    await saveNoRefund(user, 'In Season after close.');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("We couldn't save that refund decision. Try again.")
    );
    expect(onResolved).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('asks for an app restart when the server does not have the decision yet', async () => {
    denyPullRefundDecision.mockRejectedValue({ code: 'PGRST202', message: 'not found' });
    const { user } = renderRow(rosie());
    await saveNoRefund(user, 'In Season after close.');
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls[0]![1]).toMatchObject({
      action: { label: 'Restart the app' },
    });
  });

  it('shows No refund once recorded, with nothing to press', () => {
    renderRow(rosie({ refundDecision: 'denied' }));
    expect(screen.getByText('No refund')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('waits for saved decisions before offering No refund', () => {
    renderRow(rosie({ refundDecisionUnknown: true }));
    expect(screen.getByRole('button', { name: 'No refund' })).toBeDisabled();
    expect(screen.getByText('Waiting for saved refund decisions')).toBeInTheDocument();
  });

  it('offers nothing on an unpaid or refunded desk row', () => {
    const { unmount } = renderRow(
      rosie({
        paymentStatus: PaymentStatus.PENDING,
        rawPaymentStatus: 'pending',
        enrollmentPaymentStatus: PaymentStatus.PENDING,
      })
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('No online payment')).toBeInTheDocument();
    unmount();

    renderRow(rosie({ paymentStatus: PaymentStatus.REFUNDED, rawPaymentStatus: 'refunded' }));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows a later form refund over an earlier No refund', () => {
    // Codex 4877 r4: the form refund cascades `refunded` to the class, with no entry amount.
    renderRow(
      rosie({
        refundDecision: 'denied',
        paymentStatus: PaymentStatus.REFUNDED,
        rawPaymentStatus: 'refunded',
        enrollmentPaymentStatus: PaymentStatus.REFUNDED,
      })
    );
    expect(screen.getByText(REFUNDED_ON_FORM)).toBeInTheDocument();
    expect(screen.queryByText('No refund')).not.toBeInTheDocument();
  });

  it('offers no No refund on a move-up, whose payment is on the class it moved from', () => {
    renderRow(rosie({ movedFromEntryId: 'rosie-0', moneyRootEntryId: 'rosie-0' }));
    expect(screen.getByText(MOVED_UP_NOTE)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each(['group_payment', 'secretary_paid'])(
    'offers no No refund on a class paid by %s, on a form settled by check',
    paymentMethod => {
      renderRow(rosie({ paymentMethod }));
      expect(screen.getByText(DESK_PAID_NOTE)).toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    }
  );
});
