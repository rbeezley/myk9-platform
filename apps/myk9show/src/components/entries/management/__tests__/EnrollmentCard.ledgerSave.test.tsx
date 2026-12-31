import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EnrollmentCard } from '../EnrollmentCard';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EnrollmentGroup } from '@/utils/enrollmentGrouping';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type {
  EnrollmentLedgerControls,
  LedgerWriteOutcome,
} from '@/hooks/useEnrollmentLedgerActions';

type LedgerRecord = EnrollmentLedgerControls['record'];

// MYK9-2791: these tests exercise the money menu as someone who may record payments; the
// role matrix is in EnrollmentCard.paymentRight.test.tsx.
vi.mock('@/components/shows/RegistrationWorkflow/PaymentStep/useCanRecordDeskPayment', () => ({
  useCanRecordDeskPayment: () => true,
}));

vi.mock('@/components/common/CheckInStatusIndicator', () => ({
  CheckInStatusIndicator: () => null,
}));

vi.mock('@/components/entries/EmailStatusIcon', () => ({
  EmailStatusIcon: () => null,
}));

/**
 * MYK9-2156: a payment or refund dialog closes only once its ledger write
 * succeeds. A failed write keeps the dialog open with what the secretary typed
 * and says it was not saved; confirm is disabled while the write is pending.
 */

function makeEntry(): EntryManagementEntry {
  return {
    id: 'entry-1',
    registrationId: 'enroll-1',
    entryNumber: '#1',
    showId: 'show-1',
    dogId: 'dog-1',
    dogName: 'Bravo',
    ownerName: 'Jane Smith',
    ownerEmail: 'jane@test.com',
    handlerName: 'Jane Smith',
    classes: [{ id: 'cls-1', name: 'Novice A', number: '101', fee: 25, status: 'entered' }],
    totalFee: 50,
    paidAmount: 0,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date('2026-01-01'),
    lastUpdated: new Date('2026-01-01'),
  };
}

function makeGroup(paidAmount: number): EnrollmentGroup {
  return {
    groupKey: 'enroll-1',
    enrollmentId: 'enroll-1',
    confirmationNumber: 'MK9-000123',
    handlerName: 'Jane Smith',
    paymentStatus: paidAmount > 0 ? PaymentStatus.PAID_BY_CHECK : PaymentStatus.PENDING,
    totalAmount: 5000,
    totalAmountUnit: 'cents',
    paidAmount,
    cardCoveredAmount: 0,
    paymentReference: null,
    paymentMethod: null,
    rawPaymentStatus: null,
    refundAmount: null,
    refundNotes: null,
    refundedAt: null,
    entries: [makeEntry()],
  };
}

/** A ledger write the test settles by hand, so the pending state can be observed. */
function deferredRecord() {
  let settle: (outcome: LedgerWriteOutcome) => void = () => undefined;
  const record = vi.fn<LedgerRecord>(
    () =>
      new Promise<LedgerWriteOutcome>(resolve => {
        settle = resolve;
      })
  );
  return { record, settle: (outcome: LedgerWriteOutcome) => settle(outcome) };
}

function renderCard(record: LedgerRecord, paidAmount = 0) {
  render(
    <EnrollmentCard
      group={makeGroup(paidAmount)}
      onStatusChange={vi.fn()}
      onCheckInStatusChange={vi.fn()}
      onOpenArmbandDialog={vi.fn()}
      onEntryRemoved={vi.fn()}
      paymentLedger={{
        record,
        markPaidOnline: vi.fn().mockResolvedValue(true),
        todayInShowZone: '2026-09-17',
      }}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Change payment' }));
}

function openCheckPayment(record: LedgerRecord) {
  renderCard(record);
  fireEvent.click(screen.getByText('Record check payment in full'));
  fireEvent.change(screen.getByPlaceholderText('Check number (optional)'), {
    target: { value: '1042' },
  });
  fireEvent.change(screen.getByLabelText('Received on'), { target: { value: '2026-08-27' } });
}

function openPartialPayment(record: LedgerRecord) {
  renderCard(record);
  fireEvent.click(screen.getByText('Record part payment'));
  fireEvent.change(screen.getByPlaceholderText('Amount of this payment ($)'), {
    target: { value: '35' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Check' }));
  fireEvent.change(screen.getByPlaceholderText('Check number (optional)'), {
    target: { value: '2001' },
  });
}

function openPartialRefund(record: LedgerRecord) {
  renderCard(record, 50);
  fireEvent.click(screen.getByText('Record part of the money returned'));
  fireEvent.change(screen.getByLabelText(/Amount returned/i), { target: { value: '20' } });
  fireEvent.change(screen.getByLabelText(/Notes/i), { target: { value: 'handed back at desk' } });
}

describe('payment and refund dialogs keep what was typed when the save fails (MYK9-2156)', () => {
  describe('Paid in Full: Check', () => {
    it('stays open with the check number and date, and says it was not saved', async () => {
      const { record, settle } = deferredRecord();
      openCheckPayment(record);
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

      expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(record).toHaveBeenCalledTimes(1);

      settle('failed');
      expect(await screen.findByText(/^Not saved\./)).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByPlaceholderText('Check number (optional)')).toHaveValue('1042');
      expect(screen.getByLabelText('Received on')).toHaveValue('2026-08-27');
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
    });

    it('closes once the write succeeds', async () => {
      const { record, settle } = deferredRecord();
      openCheckPayment(record);
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      settle('saved');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.queryByText(/^Not saved\./)).not.toBeInTheDocument();
    });
  });

  describe('Partial Payment', () => {
    it('stays open with the amount, method and check number, and says it was not saved', async () => {
      const { record, settle } = deferredRecord();
      openPartialPayment(record);
      fireEvent.click(
        screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ })
      );

      expect(
        screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ })
      ).toBeDisabled();
      fireEvent.click(
        screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ })
      );
      expect(record).toHaveBeenCalledTimes(1);

      settle('failed');
      expect(await screen.findByText(/^Not saved\./)).toBeInTheDocument();
      expect(screen.getByPlaceholderText('Amount of this payment ($)')).toHaveValue(35);
      expect(screen.getByPlaceholderText('Check number (optional)')).toHaveValue('2001');
      expect(
        screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ })
      ).toBeEnabled();
    });

    it('closes once the write succeeds', async () => {
      const { record, settle } = deferredRecord();
      openPartialPayment(record);
      fireEvent.click(
        screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ })
      );

      settle('saved');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });
  });

  describe('Partial Refund', () => {
    it('stays open with the amount and notes, and says it was not saved', async () => {
      const { record, settle } = deferredRecord();
      openPartialRefund(record);
      fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));

      expect(screen.getByRole('button', { name: 'Record money returned' })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));
      expect(record).toHaveBeenCalledTimes(1);

      settle('failed');
      expect(await screen.findByText(/^Not saved\./)).toBeInTheDocument();
      expect(screen.getByLabelText(/Amount returned/i)).toHaveValue(20);
      expect(screen.getByLabelText(/Notes/i)).toHaveValue('handed back at desk');
      expect(screen.getByRole('button', { name: 'Record money returned' })).toBeEnabled();
    });

    it('closes once the write succeeds', async () => {
      const { record, settle } = deferredRecord();
      openPartialRefund(record);
      fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));

      settle('saved');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });
  });

  // A lost answer may still have been saved: the dialog keeps the values but
  // never says "Not saved", because a blind retry could record it twice.
  describe('when the save cannot be confirmed', () => {
    const UNCONFIRMED =
      'We could not confirm this was saved. Check the payments on this form before you try again.';

    it('Paid in Full keeps the check number and date and asks to check first', async () => {
      const { record, settle } = deferredRecord();
      openCheckPayment(record);
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

      settle('unconfirmed');
      expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument();
      expect(screen.queryByText(/^Not saved\./)).not.toBeInTheDocument();
      expect(screen.getByPlaceholderText('Check number (optional)')).toHaveValue('1042');
      expect(screen.getByLabelText('Received on')).toHaveValue('2026-08-27');
    });

    it('Partial Payment keeps the amount and check number and asks to check first', async () => {
      const { record, settle } = deferredRecord();
      openPartialPayment(record);
      fireEvent.click(
        screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ })
      );

      settle('unconfirmed');
      expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument();
      expect(screen.queryByText(/^Not saved\./)).not.toBeInTheDocument();
      expect(screen.getByPlaceholderText('Amount of this payment ($)')).toHaveValue(35);
      expect(screen.getByPlaceholderText('Check number (optional)')).toHaveValue('2001');
    });

    it('Partial Refund keeps the amount and notes and asks to check first', async () => {
      const { record, settle } = deferredRecord();
      openPartialRefund(record);
      fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));

      settle('unconfirmed');
      expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument();
      expect(screen.queryByText(/^Not saved\./)).not.toBeInTheDocument();
      expect(screen.getByLabelText(/Amount returned/i)).toHaveValue(20);
      expect(screen.getByLabelText(/Notes/i)).toHaveValue('handed back at desk');
    });
  });

  it('a retry after a failure that succeeds closes the dialog and records the same payment', async () => {
    const record = vi
      .fn<LedgerRecord>()
      .mockResolvedValueOnce('failed')
      .mockResolvedValueOnce('saved');
    openCheckPayment(record);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/^Not saved\./)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(record).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenLastCalledWith(
      'enroll-1',
      {
        kind: 'payment',
        method: 'check',
        amount: null,
        receivedOn: '2026-08-27',
        reference: '1042',
        clientPaymentId: expect.any(String),
      },
      expect.any(Array)
    );
  });
});

/** The payment id the `call`th ledger write carried (MYK9-1936). */
function sentPaymentId(record: ReturnType<typeof vi.fn<LedgerRecord>>, call: number) {
  const action = record.mock.calls[call]?.[1];
  return action?.kind === 'payment' ? action.clientPaymentId : undefined;
}

describe('every payment carries its own id, kept for a retry (MYK9-1936)', () => {
  it('a retry of the same unconfirmed Paid in Full sends the same id', async () => {
    const record = vi
      .fn<LedgerRecord>()
      .mockResolvedValueOnce('unconfirmed')
      .mockResolvedValueOnce('saved');
    openCheckPayment(record);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(2));

    const first = sentPaymentId(record, 0);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(sentPaymentId(record, 1)).toBe(first);
  });

  it('a retry of the same unconfirmed partial payment sends the same id', async () => {
    const record = vi
      .fn<LedgerRecord>()
      .mockResolvedValueOnce('unconfirmed')
      .mockResolvedValueOnce('saved');
    openPartialPayment(record);
    fireEvent.click(screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ }));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ })
      ).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(2));

    expect(sentPaymentId(record, 0)).toBeDefined();
    expect(sentPaymentId(record, 1)).toBe(sentPaymentId(record, 0));
  });

  it('a changed amount after an unconfirmed save is a new payment with a new id', async () => {
    const record = vi
      .fn<LedgerRecord>()
      .mockResolvedValueOnce('unconfirmed')
      .mockResolvedValueOnce('saved');
    openPartialPayment(record);
    fireEvent.click(screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ }));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ })
      ).toBeEnabled()
    );
    fireEvent.change(screen.getByPlaceholderText('Amount of this payment ($)'), {
      target: { value: '20' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(2));

    expect(sentPaymentId(record, 0)).toBeDefined();
    expect(sentPaymentId(record, 1)).toBeDefined();
    expect(sentPaymentId(record, 1)).not.toBe(sentPaymentId(record, 0));
  });

  it('the next payment after a confirmed save gets a new id', async () => {
    const record = vi.fn<LedgerRecord>().mockResolvedValue('saved');
    openPartialPayment(record);
    fireEvent.click(screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // The same amount and method again is a second payment, not a retry.
    fireEvent.click(screen.getByRole('button', { name: 'Change payment' }));
    fireEvent.click(screen.getByText('Record part payment'));
    fireEvent.change(screen.getByPlaceholderText('Amount of this payment ($)'), {
      target: { value: '35' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    fireEvent.click(screen.getByRole('button', { name: /^Record \$[\d.]+ (cash|check) payment$/ }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(2));

    expect(sentPaymentId(record, 0)).toBeDefined();
    expect(sentPaymentId(record, 1)).toBeDefined();
    expect(sentPaymentId(record, 1)).not.toBe(sentPaymentId(record, 0));
  });
});

/** The refund id the `call`th ledger write carried (MYK9-3772). */
function sentRefundId(record: ReturnType<typeof vi.fn<LedgerRecord>>, call: number) {
  const action = record.mock.calls[call]?.[1];
  return action?.kind === 'refund' ? action.clientPaymentId : undefined;
}

async function retryRefund(record: ReturnType<typeof vi.fn<LedgerRecord>>) {
  fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Record money returned' })).toBeEnabled()
  );
  fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));
  await waitFor(() => expect(record).toHaveBeenCalledTimes(2));
}

describe('every refund carries its own id, kept for a retry (MYK9-3772)', () => {
  it('a retry of the same unconfirmed refund sends the same id', async () => {
    const record = vi
      .fn<LedgerRecord>()
      .mockResolvedValueOnce('unconfirmed')
      .mockResolvedValueOnce('saved');
    openPartialRefund(record);
    await retryRefund(record);

    const first = sentRefundId(record, 0);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(sentRefundId(record, 1)).toBe(first);
  });

  it('a changed amount after an unconfirmed save is a new refund with a new id', async () => {
    const record = vi
      .fn<LedgerRecord>()
      .mockResolvedValueOnce('unconfirmed')
      .mockResolvedValueOnce('saved');
    openPartialRefund(record);
    fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Record money returned' })).toBeEnabled()
    );
    fireEvent.change(screen.getByLabelText(/Amount returned/i), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(2));

    expect(sentRefundId(record, 0)).toBeDefined();
    expect(sentRefundId(record, 1)).toBeDefined();
    expect(sentRefundId(record, 1)).not.toBe(sentRefundId(record, 0));
  });

  it('the next refund after a confirmed save gets a new id', async () => {
    const record = vi.fn<LedgerRecord>().mockResolvedValue('saved');
    openPartialRefund(record);
    fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // The same amount again is a second refund, not a retry.
    fireEvent.click(screen.getByRole('button', { name: 'Change payment' }));
    fireEvent.click(screen.getByText('Record part of the money returned'));
    fireEvent.change(screen.getByLabelText(/Amount returned/i), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record money returned' }));
    await waitFor(() => expect(record).toHaveBeenCalledTimes(2));

    expect(sentRefundId(record, 0)).toBeDefined();
    expect(sentRefundId(record, 1)).toBeDefined();
    expect(sentRefundId(record, 1)).not.toBe(sentRefundId(record, 0));
  });
});
