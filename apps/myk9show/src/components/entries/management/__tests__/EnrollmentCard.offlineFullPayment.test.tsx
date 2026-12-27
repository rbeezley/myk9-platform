import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { render } from '@/test/utils/testUtils';
import { EnrollmentCard } from '../EnrollmentCard';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EnrollmentGroup } from '@/utils/enrollmentGrouping';
import type { EntryManagementEntry } from '@/types/entry-management-types';

vi.mock('@/components/shows/RegistrationWorkflow/PaymentStep/useCanRecordDeskPayment', () => ({
  useCanRecordDeskPayment: () => true,
}));
vi.mock('@/components/common/CheckInStatusIndicator', () => ({
  CheckInStatusIndicator: () => null,
}));
vi.mock('@/components/entries/EmailStatusIcon', () => ({ EmailStatusIcon: () => null }));

const entry: EntryManagementEntry = {
  id: 'entry-1',
  showId: 'show-1',
  status: EntryStatus.ACCEPTED,
  paymentStatus: PaymentStatus.PENDING,
  dogName: 'Biscuit',
  dogBreed: 'Lab',
  dogId: 'dog-1',
  armbandNumber: '1',
  trialName: 'Saturday',
  trialNumber: 1,
  trialDate: '2026-09-06',
  classes: [
    {
      id: 'c1',
      name: 'Novice Container',
      number: '101',
      fee: 25,
      status: 'entered',
      level: 'Novice',
    },
  ],
  ownerName: 'Jane Doe',
  handlerName: 'Jane Doe',
  fee: 25,
  dogRegistrationNumber: 'R1',
  dogNeedsRegistration: false,
  dogCallName: 'Biscuit',
  isScored: false,
};

const group: EnrollmentGroup = {
  groupKey: 'enr-1',
  enrollmentId: 'enr-1',
  confirmationNumber: null,
  handlerName: 'Jane Doe',
  paymentStatus: PaymentStatus.PENDING,
  totalAmount: 25,
  totalAmountUnit: 'dollars',
  paidAmount: 0,
  cardCoveredAmount: 0,
  paymentReference: null,
  paymentMethod: null,
  rawPaymentStatus: 'pending',
  refundAmount: null,
  refundNotes: null,
  refundedAt: null,
  entries: [entry],
};

function renderCard() {
  render(
    <EnrollmentCard
      group={group}
      paymentLedger={{
        record: vi.fn(),
        markPaidOnline: vi.fn(),
        todayInShowZone: '2026-09-07',
      }}
      onStatusChange={vi.fn()}
      onEntryRefunded={vi.fn()}
      onEntryRemoved={vi.fn()}
      onCheckInStatusChange={vi.fn()}
      onOpenArmbandDialog={vi.fn()}
      onResendEmail={vi.fn()}
      isResendDisabled={() => false}
      showCheckInStatus={false}
    />
  );
}

afterEach(() => {
  onlineManager.setOnline(true);
});

describe('EnrollmentCard full payment while offline (MYK9-3640)', () => {
  it.each([
    ['Record cash payment in full', 'Cash'],
    ['Record check payment in full', 'Check'],
  ])('%s opens the typed-amount dialog with %s chosen', async (item, method) => {
    onlineManager.setOnline(false);
    renderCard();

    fireEvent.click(screen.getByLabelText('Change payment'));
    fireEvent.click(await screen.findByText(item));

    expect(await screen.findByRole('dialog', { name: 'Record part payment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: method })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Amount received now ($)')).toHaveValue(null);
  });

  it('still opens Paid in Full while connected', async () => {
    renderCard();

    fireEvent.click(screen.getByLabelText('Change payment'));
    fireEvent.click(await screen.findByText('Record cash payment in full'));

    expect(await screen.findByRole('dialog', { name: 'Record Cash Payment' })).toBeInTheDocument();
  });
});
