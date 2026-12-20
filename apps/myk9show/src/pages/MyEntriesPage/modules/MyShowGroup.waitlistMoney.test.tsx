/**
 * A dog waiting on the waitlist with nothing paid (MYK9-3287): the show header
 * said "Paid" over it. It owes nothing yet, and paid nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { UserEntriesSource } from '@/services/database/entries';
import { render } from '@/test/utils/testUtils';
import { day, makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import { MyShowsList } from './MyShowsList';
import { WAITLIST_NOTHING_DUE } from './myShowsCopy';
import type { EntryClass, MyEntry } from './my-entries-types';

vi.mock('@/features/payments/useMyPayments', () => ({ useMyPayments: () => ({ data: [] }) }));

const waitingRow = (): MyEntry =>
  makeRow({
    id: 'e-wait',
    dogId: 'dog-willow',
    dogName: 'Willow',
    entryStatus: EntryStatus.WAITLIST,
    paymentStatus: PaymentStatus.PENDING,
    totalFee: 30,
    classes: [
      makeClass({
        id: 'c-wait',
        trialDate: day('2026-11-14'),
        fee: 30,
        entryStatus: EntryStatus.WAITLIST,
        paymentStatus: PaymentStatus.PENDING,
        rawPaymentStatus: PaymentStatus.PENDING,
      }),
    ],
  });

const paidRow = (overrides: Partial<EntryClass> = {}): MyEntry =>
  makeRow({
    id: 'e-paid',
    registrationId: 'r2',
    dogId: 'dog-rex',
    dogName: 'Rex',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    classes: [
      makeClass({
        id: 'c-paid',
        classId: 'class-2',
        trialDate: day('2026-11-14'),
        rawPaymentStatus: PaymentStatus.PAID_ONLINE,
        ...overrides,
      }),
    ],
  });

function renderShow(rows: MyEntry[], source: UserEntriesSource = 'confirmed') {
  return render(
    <MyShowsList
      filteredEntries={toOrders(rows)}
      source={source}
      seenResultReleaseKeys={new Set<string>()}
      now={NOW}
      onCheckInDay={vi.fn()}
      onOpenCheckIn={vi.fn()}
      onOpenEdit={vi.fn()}
      onOpenReceipts={vi.fn()}
      onLeaveClass={vi.fn()}
    />
  );
}

describe('My Shows money words for a waitlisted, unpaid dog', () => {
  it('reads Waitlisted and Nothing due now, never Paid, with the next step', () => {
    renderShow([waitingRow()]);
    expect(screen.queryByText('Paid')).not.toBeInTheDocument();
    expect(screen.getByText('Waitlisted')).toBeInTheDocument();
    expect(screen.getByText('Nothing due now')).toBeInTheDocument();
    expect(screen.getByText(WAITLIST_NOTHING_DUE)).toBeInTheDocument();
    // No pay action for money nobody owes yet.
    expect(screen.queryByRole('link', { name: /pay/i })).not.toBeInTheDocument();
  });

  it('keeps Paid for a paid dog beside a waitlisted one', () => {
    renderShow([paidRow(), waitingRow()]);
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText('Waitlist: nothing due now')).toBeInTheDocument();
    expect(screen.getAllByText(WAITLIST_NOTHING_DUE)).toHaveLength(1);
  });

  it('still says Paid for a fully paid show, with no waitlist note', () => {
    renderShow([paidRow()]);
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.queryByText(WAITLIST_NOTHING_DUE)).not.toBeInTheDocument();
  });

  it('says Free entry for a waived fee instead of Paid', () => {
    renderShow([
      paidRow({
        fee: 0,
        paymentStatus: PaymentStatus.WAIVED,
        rawPaymentStatus: PaymentStatus.WAIVED,
      }),
    ]);
    expect(screen.getByText('Free entry')).toBeInTheDocument();
    expect(screen.queryByText('Paid')).not.toBeInTheDocument();
  });

  it('states no money word when the rows were never confirmed', () => {
    renderShow([waitingRow()], 'replica-offline');
    expect(screen.queryByText('Paid')).not.toBeInTheDocument();
    expect(screen.queryByText('Nothing due now')).not.toBeInTheDocument();
    expect(screen.queryByText(WAITLIST_NOTHING_DUE)).not.toBeInTheDocument();
  });
});

describe('a dog with a waitlisted class and a class that still owes', () => {
  it('puts the note on the waitlisted class row only', () => {
    renderShow([
      makeRow({
        id: 'e-mixed',
        dogId: 'dog-willow',
        dogName: 'Willow',
        entryStatus: EntryStatus.ACCEPTED,
        paymentStatus: PaymentStatus.PENDING,
        totalFee: 60,
        classes: [
          makeClass({
            id: 'c-wait',
            name: 'Container Novice A',
            trialDate: day('2026-11-14'),
            entryStatus: EntryStatus.WAITLIST,
            paymentStatus: PaymentStatus.PENDING,
            rawPaymentStatus: PaymentStatus.PENDING,
          }),
          makeClass({
            id: 'c-owed',
            classId: 'class-2',
            name: 'Interior Novice A',
            trialDate: day('2026-11-14'),
            paymentStatus: PaymentStatus.PENDING,
            rawPaymentStatus: PaymentStatus.PENDING,
          }),
        ],
      }),
    ]);
    const notes = screen.getAllByText(WAITLIST_NOTHING_DUE);
    expect(notes).toHaveLength(1);
    const row = notes[0].closest('.myk9-entries-class-row');
    expect(row).toHaveTextContent('Container Novice A');
    expect(row).not.toHaveTextContent('Interior Novice A');
  });

  it('gives no waitlist note to a paid dog moved up and then waitlisted', () => {
    // The destination row is money-neutral; the fee stays on the moved origin.
    renderShow([
      makeRow({
        id: 'e-moved',
        dogId: 'dog-juni',
        dogName: 'Juni',
        entryStatus: EntryStatus.WAITLIST,
        paymentStatus: PaymentStatus.PAID_ONLINE,
        classes: [
          makeClass({
            id: 'c-origin',
            trialDate: day('2026-11-14'),
            entryStatus: EntryStatus.MOVED,
            status: 'moved',
            paymentStatus: PaymentStatus.PAID_ONLINE,
            rawPaymentStatus: PaymentStatus.PAID_ONLINE,
          }),
          makeClass({
            id: 'c-dest',
            classId: 'class-2',
            trialDate: day('2026-11-14'),
            movedFromEntryId: 'c-origin',
            fee: 0,
            entryStatus: EntryStatus.WAITLIST,
            paymentStatus: PaymentStatus.PENDING,
            rawPaymentStatus: PaymentStatus.PENDING,
          }),
        ],
      }),
    ]);
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.queryByText(WAITLIST_NOTHING_DUE)).not.toBeInTheDocument();
  });
});
