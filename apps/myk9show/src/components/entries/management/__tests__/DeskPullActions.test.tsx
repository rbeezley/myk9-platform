import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { PullReconciliationActions } from '../PullReconciliationActions';
import { useState } from 'react';
import { QueryClient } from '@tanstack/react-query';
import { useEnrollmentLedgerActions } from '@/hooks/useEnrollmentLedgerActions';
import {
  DESK_PAID_NOTE,
  MOVED_UP_NOTE,
  NOT_ON_FORM_YET,
  REFUNDED_ON_FORM,
  SECRETARY_RECORDS_REFUNDS,
} from '../DeskPullActions';
import { DeskRefundLedgerContext } from '../deskRefundLedgerContext';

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

function sibling(entry: EntryManagementEntry): EntryManagementEntry {
  return {
    ...entry,
    id: 'rosie-2',
    entryStatus: EntryStatus.ACCEPTED,
    rawEntryStatus: 'entered',
    withdrawalReasonCode: null,
  };
}

/**
 * The Pulls row as Entry Management mounts it: the page's entries in state, its real form ledger,
 * and the context Pulls records through. The row re-renders from the page's entries, so what it
 * shows after a refund is the server's answer applied, never a reload.
 */
function Harness({
  initial,
  canRecordPayments,
  onResolved,
  onOpenRefund,
}: {
  initial: EntryManagementEntry;
  canRecordPayments: boolean | undefined;
  onResolved: () => void;
  onOpenRefund: (entry: EntryManagementEntry) => void;
}) {
  // Rosie's other class on the same form, still paid: the page always loads the whole form.
  const [entries, setEntries] = useState([initial, sibling(initial)]);
  const ledger = useEnrollmentLedgerActions({ setEntries, showTimeZone: 'America/Chicago' });
  const entry = entries[0]!;
  return (
    <DeskRefundLedgerContext.Provider
      value={{ recordClassRefund: ledger.recordClassRefund, canRecordPayments }}
    >
      <PullReconciliationActions
        entry={entry}
        onOpenRefund={onOpenRefund}
        onResolved={onResolved}
      />
    </DeskRefundLedgerContext.Provider>
  );
}

function renderRow(
  entry: EntryManagementEntry,
  options: { canRecordPayments: boolean | undefined } = { canRecordPayments: true }
) {
  const { canRecordPayments } = options;
  const onResolved = vi.fn();
  const onOpenRefund = vi.fn();
  const view = render(
    <Harness
      initial={entry}
      canRecordPayments={canRecordPayments}
      onResolved={onResolved}
      onOpenRefund={onOpenRefund}
    />
  );
  return { ...view, onResolved, onOpenRefund };
}

// The server's answer to Rosie's class refund: the form part-refunded, Rosie's class refunded.
const RECORDED = {
  id: 'form-rosie',
  payment_status: 'partial_refund',
  paid_amount: 60,
  payment_reference: null,
  refund_amount: 30,
  refund_notes: 'Check 1042 mailed',
  refunded_at: '2026-12-05T15:00:00Z',
  entries: [
    { id: 'rosie-1', payment_status: 'refunded' },
    { id: 'rosie-2', payment_status: 'paid' },
  ],
};

async function saveNoRefund(user: ReturnType<typeof renderRow>['user'], reason: string) {
  await user.click(screen.getByRole('button', { name: 'No refund' }));
  await user.type(screen.getByLabelText('Why is there no refund?'), reason);
  await user.click(screen.getByRole('button', { name: 'Save' }));
}

describe('Pulls desk-paid row (MYK9-2736, MYK9-2806)', () => {
  beforeEach(() => {
    recordEntryDeskRefund.mockReset().mockResolvedValue(RECORDED);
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

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Refund recorded'));
    expect(recordEntryDeskRefund).toHaveBeenCalledTimes(1);
    expect(recordEntryDeskRefund).toHaveBeenCalledWith({
      entryId: 'rosie-1',
      amount: 30,
      method: 'check',
      note: 'Check 1042 mailed',
    });
    // The card refund dialog (Stripe) is never opened from a desk row, and nothing reloads.
    expect(onOpenRefund).not.toHaveBeenCalled();
    expect(onResolved).not.toHaveBeenCalled();
  });

  it("shows the server's answer at once: the class refunded, never offered again, no reload", async () => {
    // Codex 4877 r2: a reload from the device's copy could still say paid and offer it again.
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    const { user, onResolved } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    await user.click(screen.getByRole('button', { name: 'Record refund' }));

    expect(
      await screen.findByText('Refund recorded', { selector: 'div,span' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record refund' })).not.toBeInTheDocument();
    expect(onResolved).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['show-payments'] });
    invalidate.mockRestore();
  });

  it('says why when the server refuses the refund, and keeps the class offered', async () => {
    recordEntryDeskRefund.mockRejectedValue({
      code: '22023',
      hint: 'already_decided',
      message: 'x',
    });
    const { user } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('"No refund" is already recorded for this class.')
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('tells a caller without the payment right why, and offers only No refund', async () => {
    // Codex 4877 r2: a club admin may decide "No refund" but may not record money.
    const { unmount } = renderRow(rosie(), { canRecordPayments: false });
    expect(screen.queryByRole('button', { name: 'Record refund' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No refund' })).toBeEnabled();
    expect(screen.getByText(SECRETARY_RECORDS_REFUNDS)).toBeInTheDocument();
    unmount();

    renderRow(rosie(), { canRecordPayments: undefined });
    expect(screen.getByRole('button', { name: 'Record refund' })).toBeDisabled();
  });

  it('words a server-side permission refusal, not "try again"', async () => {
    recordEntryDeskRefund.mockRejectedValue({ code: '42501', message: 'not authorized' });
    const { user } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    await user.click(screen.getByRole('button', { name: 'Record refund' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Only the show secretary/))
    );
  });

  it('cannot save No refund without a reason', async () => {
    const { user } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'No refund' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(screen.getByLabelText('Why is there no refund?'), '   ');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('keeps the row open and says try again when saving No refund fails', async () => {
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

  it('offers nothing on a row refunded on its form', () => {
    renderRow(rosie({ paymentStatus: PaymentStatus.REFUNDED, rawPaymentStatus: 'refunded' }));
    expect(screen.getByText(REFUNDED_ON_FORM)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('records No refund with the typed reason', async () => {
    const { user, onResolved } = renderRow(rosie());
    await user.click(screen.getByRole('button', { name: 'No refund' }));
    await user.type(screen.getByLabelText('Why is there no refund?'), 'In Season after close.');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(denyPullRefundDecision).toHaveBeenCalledTimes(1);
    expect(denyPullRefundDecision).toHaveBeenCalledWith('rosie-1', 'In Season after close.');
    expect(toast.success).toHaveBeenCalledWith('No refund recorded');
    expect(recordEntryDeskRefund).not.toHaveBeenCalled();
  });

  it('shows the decision once recorded: refunded at the desk, or No refund', () => {
    const { unmount } = renderRow(
      rosie({
        paymentStatus: PaymentStatus.REFUNDED,
        rawPaymentStatus: 'refunded',
        enrollmentPaymentStatus: PaymentStatus.PARTIAL_REFUND,
        classRefunded: true,
      })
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
    expect(screen.getByText(MOVED_UP_NOTE)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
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
    'offers neither action on a class paid by %s, on a form settled by check',
    paymentMethod => {
      renderRow(rosie({ paymentMethod }));
      expect(screen.getByText(DESK_PAID_NOTE)).toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
    }
  );
});
