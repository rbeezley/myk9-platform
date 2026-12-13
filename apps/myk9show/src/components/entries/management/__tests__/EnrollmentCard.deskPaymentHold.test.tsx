import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { keepDeskPayment } from '@/features/payments/deskPayments/deskPaymentStore';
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
 * MYK9-2479: while this device holds a payment for the form that has not been sent, a change to
 * what the whole form owes waits; a payment kept on the device closes its dialog.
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

function renderCard(record: LedgerRecord) {
  render(
    <EnrollmentCard
      group={makeGroup(0)}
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

function keepOne(ownerId = 'someone-else') {
  keepDeskPayment({
    clientPaymentId: 'pay-1',
    ownerId,
    enrollmentId: 'enroll-1',
    showId: 'show-1',
    method: 'cash',
    amount: 20,
    receivedOn: '2026-09-17',
    reference: null,
    attempted: false,
  });
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
});

describe("form-wide changes wait for this device's unsent payments (MYK9-2479)", () => {
  it.each(['Paid in Full: Cash…', 'Paid in Full: Check…', 'Paid in Full: Online…', 'Payment Due…'])(
    '%s does not open while a payment for the form waits on this device',
    item => {
      keepOne();
      const record = vi.fn<LedgerRecord>();
      renderCard(record);
      fireEvent.click(screen.getByText(item));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(record).not.toHaveBeenCalled();
    }
  );

  it('Paid in Full opens as usual when nothing waits', () => {
    renderCard(vi.fn<LedgerRecord>());
    fireEvent.click(screen.getByText('Paid in Full: Cash…'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Partial Payment still opens: another payment only adds to the form', () => {
    keepOne();
    renderCard(vi.fn<LedgerRecord>());
    fireEvent.click(screen.getByText('Partial Payment…'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('Partial Payment with no connection (MYK9-2479)', () => {
  function fill(receivedOn = '2026-09-17') {
    fireEvent.click(screen.getByText('Partial Payment…'));
    fireEvent.change(screen.getByPlaceholderText('Amount of this payment ($)'), {
      target: { value: '35' },
    });
    fireEvent.change(screen.getByLabelText('Received on'), { target: { value: receivedOn } });
  }

  it('closes once the payment is kept on this device', async () => {
    const record = vi.fn<LedgerRecord>().mockResolvedValue('kept' as LedgerWriteOutcome);
    renderCard(record);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Record Payment' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(record).toHaveBeenCalledWith(
      'enroll-1',
      expect.objectContaining({ kind: 'payment', amount: 35, clientPaymentId: expect.any(String) })
    );
  });

  it('refuses a received date after today before anything is saved', () => {
    const record = vi.fn<LedgerRecord>();
    renderCard(record);
    fill('2026-09-18');
    expect(screen.getByTestId('received-on-future')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record Payment' })).toBeDisabled();
    expect(record).not.toHaveBeenCalled();
  });
});
