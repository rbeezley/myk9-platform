/**
 * MYK9-1930: a day-of desk entry gets its entry form from the server when it syncs.
 *
 * Until then (saved on this device only) its card offers one thing (MYK9-2481): Record payment,
 * a typed cash or check amount saved on this device and sent after the entry. Paid in Full and
 * Payment Due wait for the form. Once synced, the entry carries its form id and groups under
 * that form, so the form's own Cash / Check controls are there.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EnrollmentCard } from '../EnrollmentCard';
import { SAVED_ON_DEVICE_PAYMENT_NOTE, SAVED_ON_DEVICE_RECORD_NOTE } from '../enrollmentPayment';
import { groupEntriesByEnrollment } from '@/utils/enrollmentGrouping';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';

// MYK9-2791: these tests exercise the money menu as someone who may record payments; the
// role matrix is in EnrollmentCard.paymentRight.test.tsx.
vi.mock('@/components/shows/RegistrationWorkflow/PaymentStep/useCanRecordDeskPayment', () => ({
  useCanRecordDeskPayment: () => true,
}));

vi.mock('@/components/common/CheckInStatusIndicator', () => ({
  CheckInStatusIndicator: ({ status }: { status: string }) => <span>{status}</span>,
}));

vi.mock('@/components/entries/EmailStatusIcon', () => ({
  EmailStatusIcon: () => null,
}));

/** A "Cash (pay at show)" late entry as the Entries page maps it. */
function lateEntry(overrides: Partial<EntryManagementEntry> = {}): EntryManagementEntry {
  return {
    id: 'late-1',
    registrationId: '',
    entryNumber: '120',
    showId: 'show-1',
    dogId: 'dog-1',
    dogName: 'Pepper',
    ownerName: 'Dana Reyes',
    ownerEmail: 'dana@example.test',
    handlerName: 'Dana Reyes',
    classes: [{ id: 'late-1', name: 'Interior Novice A', number: '1', fee: 35, status: 'entered' }],
    totalFee: 35,
    paidAmount: 0,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PENDING,
    rawPaymentStatus: 'pending',
    paymentMethod: 'cash',
    submittedAt: new Date('2026-11-18T15:00:00Z'),
    lastUpdated: new Date('2026-11-18T15:00:00Z'),
    ...overrides,
  };
}

const ledger = {
  record: vi.fn().mockResolvedValue('saved'),
  markPaidOnline: vi.fn().mockResolvedValue(true),
  todayInShowZone: '2026-11-18',
};

function renderGroupOf(entry: EntryManagementEntry) {
  const groups = groupEntriesByEnrollment([entry]);
  expect(groups).toHaveLength(1);
  render(
    <EnrollmentCard
      group={groups[0]!}
      onStatusChange={vi.fn()}
      onCheckInStatusChange={vi.fn()}
      onOpenArmbandDialog={vi.fn()}
      onEntryRemoved={vi.fn()}
      paymentLedger={ledger}
    />
  );
  return groups[0]!;
}

describe('EnrollmentCard: a late entry and its entry form (MYK9-1930)', () => {
  it('offers Record payment only while the entry is saved on this device only (MYK9-2481)', () => {
    const group = renderGroupOf(lateEntry({ savedOnDeviceOnly: true }));

    expect(group.enrollmentId).toBeNull();
    expect(screen.getByText(SAVED_ON_DEVICE_RECORD_NOTE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change payment' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Paid in Full/)).not.toBeInTheDocument();
    // It never reads as paid.
    expect(screen.queryByText(/^Paid/)).not.toBeInTheDocument();
  });

  it('says nothing about the device for a formless entry that is already on the server', () => {
    renderGroupOf(lateEntry());

    expect(screen.queryByText(SAVED_ON_DEVICE_PAYMENT_NOTE)).not.toBeInTheDocument();
    expect(screen.queryByText(SAVED_ON_DEVICE_RECORD_NOTE)).not.toBeInTheDocument();
  });

  it('once synced, groups under its entry form with the form’s Cash and Check controls', () => {
    const group = renderGroupOf(
      lateEntry({
        registrationId: 'form-1',
        confirmationNumber: 'MK9-001930',
        enrollmentPaymentStatus: PaymentStatus.PENDING,
        enrollmentTotalAmount: 3500,
        enrollmentPaidAmount: 0,
        enrollmentCardCoveredCents: 0,
      })
    );

    expect(group.enrollmentId).toBe('form-1');
    expect(screen.queryByText(SAVED_ON_DEVICE_PAYMENT_NOTE)).not.toBeInTheDocument();
    expect(screen.queryByText(SAVED_ON_DEVICE_RECORD_NOTE)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change payment' }));
    expect(screen.getByText('Record cash payment in full')).toBeInTheDocument();
    expect(screen.getByText('Record check payment in full')).toBeInTheDocument();
  });

  it('records a typed payment named by the entry, with no form id (MYK9-2481)', async () => {
    ledger.record.mockClear();
    renderGroupOf(lateEntry({ savedOnDeviceOnly: true }));

    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
    // The form it joins is not known yet, so no balance is quoted from this one entry.
    expect(screen.queryByTestId('partial-payment-balance')).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Amount of this payment ($)'), {
      target: { value: '20' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cash' }));
    fireEvent.click(screen.getByRole('button', { name: 'Record $20 cash payment' }));

    await waitFor(() =>
      expect(ledger.record).toHaveBeenCalledWith(
        '',
        expect.objectContaining({
          kind: 'payment',
          method: 'cash',
          amount: 20,
          clientPaymentId: expect.any(String),
        }),
        ['late-1']
      )
    );
  });

  it('matches a moved-up entry’s payments by the entry its money stayed on', async () => {
    ledger.record.mockClear();
    renderGroupOf(
      lateEntry({
        id: 'late-2',
        moneyRootEntryId: 'late-1',
        registrationId: 'form-1',
        confirmationNumber: 'MK9-001930',
        enrollmentPaymentStatus: PaymentStatus.PENDING,
        enrollmentTotalAmount: 3500,
        enrollmentPaidAmount: 0,
        enrollmentCardCoveredCents: 0,
      })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Change payment' }));
    fireEvent.click(screen.getByText('Record part payment'));
    fireEvent.change(screen.getByPlaceholderText('Amount of this payment ($)'), {
      target: { value: '20' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cash' }));
    fireEvent.click(screen.getByRole('button', { name: 'Record $20 cash payment' }));

    await waitFor(() =>
      expect(ledger.record).toHaveBeenCalledWith(
        'form-1',
        expect.objectContaining({ kind: 'payment', amount: 20 }),
        ['late-2', 'late-1']
      )
    );
  });
});
