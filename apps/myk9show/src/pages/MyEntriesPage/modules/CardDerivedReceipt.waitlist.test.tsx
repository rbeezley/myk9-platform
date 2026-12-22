/**
 * MYK9-3325: the card-derived receipt for a class waiting on the waitlist with
 * nothing paid. Such a class owes nothing until a spot is offered, so its fee
 * stays out of the receipt's Total, and the Payment Status badge prints the
 * same words as the show header and the receipt chooser, never "Pending".
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import { CardDerivedReceipt } from './CardDerivedReceipt';
import type { EntryClass } from './my-entries-types';

function waitingClass(): EntryClass {
  return makeClass({
    id: 'c-wait',
    classId: 'class-wait',
    name: 'Exterior Novice A',
    entryStatus: EntryStatus.WAITLIST,
    paymentStatus: PaymentStatus.PENDING,
    rawPaymentStatus: PaymentStatus.PENDING,
    paymentMethod: 'cash',
    fee: 30,
  });
}

function paidCashClass(): EntryClass {
  return makeClass({
    id: 'c-paid',
    classId: 'class-paid',
    name: 'Interior Novice A',
    paymentStatus: PaymentStatus.PAID_BY_CASH,
    rawPaymentStatus: PaymentStatus.PAID_BY_CASH,
    paymentMethod: 'cash',
    fee: 25,
  });
}

function owedCashClass(): EntryClass {
  return makeClass({
    id: 'c-owed',
    classId: 'class-owed',
    name: 'Container Novice A',
    paymentStatus: PaymentStatus.PENDING,
    rawPaymentStatus: PaymentStatus.PENDING,
    paymentMethod: 'cash',
    fee: 20,
  });
}

function renderReceipt(classes: EntryClass[], paymentStatus: PaymentStatus) {
  const [entry] = toOrders([
    makeRow({
      entryStatus: classes[0].entryStatus ?? EntryStatus.ACCEPTED,
      paymentStatus,
      paymentMethod: 'cash',
      totalFee: classes.reduce((sum, cls) => sum + cls.fee, 0),
      classes,
    }),
  ]);
  render(
    <CardDerivedReceipt
      dialog={{ open: true, entry }}
      entry={entry}
      user={{ email: 'exhibitor@example.com' }}
      onClose={vi.fn()}
    />
  );
}

/** The figure printed under the card-derived receipt's "Total" label. */
function totalFigure(): string | null | undefined {
  return screen.getByText('Total').nextElementSibling?.textContent;
}

describe('CardDerivedReceipt — waitlisted classes (MYK9-3325)', () => {
  it('a waitlisted-only order with nothing paid owes nothing and is not Pending', () => {
    renderReceipt([waitingClass()], PaymentStatus.PENDING);

    expect(totalFigure()).toBe('$0.00');
    expect(screen.getByText('(Waitlist: nothing due now)')).toBeInTheDocument();
    expect(screen.getByText('Waitlisted · Nothing due now')).toBeInTheDocument();
    expect(screen.queryByText('Pending')).not.toBeInTheDocument();
  });

  it('a paid class beside a waitlisted one totals only the paid fee', () => {
    renderReceipt([paidCashClass(), waitingClass()], PaymentStatus.PAID_BY_CASH);

    expect(totalFigure()).toBe('$25.00');
    expect(screen.getByText('Paid · Waitlist: nothing due now')).toBeInTheDocument();
    // The waitlisted fee is still listed on its own row, marked nothing due.
    expect(screen.getByText('$30.00')).toBeInTheDocument();
    expect(screen.getAllByText('(Waitlist: nothing due now)')).toHaveLength(1);
  });

  it('still says Pending while a cash fee is owed, and leaves the waitlisted fee out', () => {
    renderReceipt([owedCashClass(), waitingClass()], PaymentStatus.PENDING);

    expect(totalFigure()).toBe('$20.00');
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  it('a fully paid order still says Paid with its full total', () => {
    renderReceipt([paidCashClass()], PaymentStatus.PAID_BY_CASH);

    expect(totalFigure()).toBe('$25.00');
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.queryByText('(Waitlist: nothing due now)')).not.toBeInTheDocument();
  });
});
