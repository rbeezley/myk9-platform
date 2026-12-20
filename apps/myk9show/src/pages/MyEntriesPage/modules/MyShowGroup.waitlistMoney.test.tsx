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
import { OrdersReceiptsList } from './OrdersReceiptsList';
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
    expect(
      screen.getByText(
        'Container Novice A is on the waitlist. Nothing is due for it now. If the show secretary accepts it, you pay then.'
      )
    ).toBeInTheDocument();
    // No pay action for money nobody owes yet.
    expect(screen.queryByRole('link', { name: /pay/i })).not.toBeInTheDocument();
  });

  it('keeps Paid for a paid dog beside a waitlisted one', () => {
    renderShow([paidRow(), waitingRow()]);
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText('Waitlist: nothing due now')).toBeInTheDocument();
    expect(screen.getAllByText(/is on the waitlist/)).toHaveLength(1);
  });

  it('still says Paid for a fully paid show, with no waitlist note', () => {
    renderShow([paidRow()]);
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.queryByText(/on the waitlist/)).not.toBeInTheDocument();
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
    expect(screen.queryByText(/on the waitlist/)).not.toBeInTheDocument();
  });
});

describe('a dog with a waitlisted class and a class that still owes', () => {
  it('names only the waitlisted class in the note', () => {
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
    const note = screen.getByText(/on the waitlist/);
    expect(note).toHaveTextContent(/^Container Novice A is on the waitlist/);
    expect(note).not.toHaveTextContent('Interior Novice A');
  });
});

describe('the receipt chooser for an order holding a waitlisted class', () => {
  const order = (cashClass: boolean) =>
    toOrders([
      makeRow({
        entryStatus: EntryStatus.WAITLIST,
        paymentStatus: PaymentStatus.PENDING,
        paymentMethod: cashClass ? 'cash' : 'online',
        classes: [
          makeClass({
            id: 'c-wait',
            entryStatus: EntryStatus.WAITLIST,
            paymentStatus: PaymentStatus.PENDING,
            rawPaymentStatus: PaymentStatus.PENDING,
          }),
          ...(cashClass
            ? [
                makeClass({
                  id: 'c-cash',
                  classId: 'class-2',
                  paymentStatus: PaymentStatus.PENDING,
                  rawPaymentStatus: PaymentStatus.PENDING,
                  paymentMethod: 'cash',
                }),
              ]
            : []),
        ],
      }),
    ]);

  function renderChooser(orders: MyEntry[]) {
    return render(
      <OrdersReceiptsList orders={orders} mode="receipt" moneyKind="settled" onSelect={vi.fn()} />
    );
  }

  it('says nothing is due instead of Paid when nothing was paid', () => {
    renderChooser(order(false));
    expect(screen.getByText(/Waitlisted · Nothing due now/)).toBeInTheDocument();
    expect(screen.queryByText(/Paid/)).not.toBeInTheDocument();
  });

  it('says Pay at show, not Paid or nothing due, while a cash class is still owed', () => {
    renderChooser(order(true));
    expect(screen.getByText(/Pay at show/)).toBeInTheDocument();
    expect(screen.queryByText(/Paid/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing due now/)).not.toBeInTheDocument();
  });
});
