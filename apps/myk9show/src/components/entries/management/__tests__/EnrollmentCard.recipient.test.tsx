import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EnrollmentCard } from '../EnrollmentCard';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EnrollmentGroup } from '@/utils/enrollmentGrouping';
import type { EntryManagementEntry, EntryClass } from '@/types/entry-management-types';

vi.mock('@/components/common/CheckInStatusIndicator', () => ({
  CheckInStatusIndicator: () => null,
}));

vi.mock('@/components/entries/EmailStatusIcon', () => ({
  EmailStatusIcon: () => null,
}));

vi.mock('@/features/email-delivery-history', () => ({
  ExhibitorEmailHistory: ({ recipientEmails }: { recipientEmails: string[] }) => (
    <div data-testid="email-history">{recipientEmails.join(', ')}</div>
  ),
}));

function makeClass(overrides: Partial<EntryClass> = {}): EntryClass {
  return {
    id: 'cls-1',
    name: 'Novice A',
    number: '101',
    fee: 25,
    status: 'entered',
    ...overrides,
  };
}

function makeEntry(overrides: Partial<EntryManagementEntry> = {}): EntryManagementEntry {
  return {
    id: 'entry-1',
    registrationId: 'reg-1',
    entryNumber: '#1',
    showId: 'show-1',
    dogId: 'dog-1',
    dogName: 'Bravo',
    ownerName: 'Jane Smith',
    ownerEmail: 'jane@test.com',
    handlerName: 'Jane Smith',
    classes: [makeClass()],
    totalFee: 50,
    paidAmount: 50,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    submittedAt: new Date('2026-01-01'),
    lastUpdated: new Date('2026-01-01'),
    ...overrides,
  };
}

function makeGroup(overrides: Partial<EnrollmentGroup> = {}): EnrollmentGroup {
  return {
    groupKey: 'enroll-1',
    enrollmentId: 'enroll-1',
    confirmationNumber: 'MK9-000123',
    handlerName: 'Jane Smith',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    totalAmount: 5000,
    totalAmountUnit: 'cents',
    paidAmount: 50,
    cardCoveredAmount: 0,
    paymentReference: null,
    paymentMethod: null,
    rawPaymentStatus: null,
    refundAmount: null,
    refundNotes: null,
    refundedAt: null,
    entries: [makeEntry()],
    ...overrides,
  };
}

const defaultProps = {
  group: makeGroup(),
  onStatusChange: vi.fn(),
  onCheckInStatusChange: vi.fn(),
  onOpenArmbandDialog: vi.fn(),
  onEntryRemoved: vi.fn(),
  onBulkStatusChange: vi.fn(),
  paymentLedger: {
    record: vi.fn().mockResolvedValue('saved'),
    markPaidOnline: vi.fn().mockResolvedValue(true),
    todayInShowZone: '2026-09-17',
  },
};

// MYK9-2506: every exhibitor email goes to the dog's OWNER, never the handler.
describe('EnrollmentCard exhibitor email recipient (MYK9-2506)', () => {
  const handlerNotOwner = (ownerEmail: string) =>
    makeGroup({
      handlerName: 'Hannah Handler',
      entries: [
        makeEntry({
          ownerName: 'Owen Owner',
          ownerEmail,
          handlerName: 'Hannah Handler',
          handlerId: 'handler-person',
        }),
      ],
    });

  it('greets the owner and filters the delivery history by the owner address', () => {
    render(
      <EnrollmentCard
        {...defaultProps}
        group={handlerNotOwner('owen@test.com')}
        onSendDecisionEmail={vi.fn().mockResolvedValue(undefined)}
      />
    );
    expect(screen.getByTestId('email-history')).toHaveTextContent('owen@test.com');
    fireEvent.click(screen.getByText('Email Exhibitor'));
    expect(screen.getByText('Owen Owner', { selector: 'strong' })).toBeInTheDocument();
  });

  it('says there is no address when the owner has none, whatever the handler has', () => {
    render(
      <EnrollmentCard
        {...defaultProps}
        group={handlerNotOwner('')}
        onSendDecisionEmail={vi.fn().mockResolvedValue(undefined)}
      />
    );
    expect(screen.getByText(/no email address on file/i)).toBeInTheDocument();
    expect(screen.queryByText('Email Exhibitor')).not.toBeInTheDocument();
    expect(screen.queryByTestId('email-history')).not.toBeInTheDocument();
  });

  it('names both owners and shows one history across their addresses on a two-owner form', () => {
    render(
      <EnrollmentCard
        {...defaultProps}
        group={makeGroup({
          handlerName: 'Hannah Handler',
          entries: [
            makeEntry({ ownerId: 'p-owen', ownerName: 'Owen Owner', ownerEmail: 'owen@test.com' }),
            makeEntry({
              id: 'entry-2',
              dogId: 'dog-2',
              dogName: 'Pepper',
              ownerId: 'p-olive',
              ownerName: 'Olive Other',
              ownerEmail: 'olive@test.com',
            }),
          ],
        })}
        onSendDecisionEmail={vi.fn().mockResolvedValue(undefined)}
      />
    );
    const histories = screen.getAllByTestId('email-history').map(node => node.textContent);
    expect(histories).toEqual(['owen@test.com, olive@test.com']);
    fireEvent.click(screen.getByText('Email Exhibitor'));
    expect(
      screen.getByText('Owen Owner and Olive Other', { selector: 'strong' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Each owner gets their own email/)).toBeInTheDocument();
  });
});
