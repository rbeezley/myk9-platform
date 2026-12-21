import { describe, expect, it } from 'vitest';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import type { EntryClass } from './my-entries-types';
import { describeOrderReceiptMoney } from './orderReceiptMoney';

function waitingClass(overrides: Partial<EntryClass> = {}): EntryClass {
  return makeClass({
    id: 'c-wait',
    classId: 'class-wait',
    name: 'Exterior Novice A',
    entryStatus: EntryStatus.WAITLIST,
    paymentStatus: PaymentStatus.PENDING,
    rawPaymentStatus: PaymentStatus.PENDING,
    paymentMethod: 'online',
    fee: 30,
    ...overrides,
  });
}

function cashOwedClass(overrides: Partial<EntryClass> = {}): EntryClass {
  return makeClass({
    id: 'c-cash',
    classId: 'class-cash',
    name: 'Interior Novice A',
    paymentStatus: PaymentStatus.PENDING,
    rawPaymentStatus: PaymentStatus.PENDING,
    paymentMethod: 'cash',
    fee: 20,
    ...overrides,
  });
}

function moneyFor(classes: EntryClass[], paymentStatus = PaymentStatus.PENDING) {
  const [order] = toOrders([
    makeRow({
      entryStatus: classes[0].entryStatus ?? EntryStatus.ACCEPTED,
      paymentStatus,
      paymentMethod: classes[0].paymentMethod ?? null,
      totalFee: classes.reduce((sum, cls) => sum + cls.fee, 0),
      classes,
    }),
  ]);
  return describeOrderReceiptMoney(order);
}

describe('describeOrderReceiptMoney (MYK9-3307)', () => {
  it('reads "Nothing due now" with no figure for a waitlisted order with nothing paid', () => {
    expect(moneyFor([waitingClass()])).toEqual({
      words: 'Waitlisted · Nothing due now',
      amountCents: null,
    });
  });

  it('quotes cash still owed as pay at the show, with the amount actually owed', () => {
    // The waitlisted $30 class owes nothing, so the figure is the $20 cash
    // fee alone, never the $50 order total.
    expect(moneyFor([cashOwedClass(), waitingClass()])).toEqual({
      words: '$20.00 to pay at the show',
      amountCents: 2000,
    });
  });

  it('quotes a check still owed the same way', () => {
    expect(moneyFor([cashOwedClass({ paymentMethod: 'check' })])).toEqual({
      words: '$20.00 to pay at the show',
      amountCents: 2000,
    });
  });

  it('keeps the paid half beside a cash fee still owed', () => {
    expect(
      moneyFor([
        makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_ONLINE, fee: 25 }),
        cashOwedClass(),
      ])
    ).toEqual({ words: '$25.00 paid · $20.00 to pay at the show', amountCents: 4500 });
  });

  it('says Paid only beside a paid row, and leaves the waitlisted fee out of the figure', () => {
    expect(
      moneyFor(
        [
          makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_ONLINE, fee: 25 }),
          waitingClass(),
        ],
        PaymentStatus.PAID_ONLINE
      )
    ).toEqual({ words: 'Paid · Waitlist: nothing due now', amountCents: 2500 });
  });

  it('says Paid for a fully paid order', () => {
    expect(
      moneyFor(
        [makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_BY_CHECK, fee: 25 })],
        PaymentStatus.PAID_BY_CHECK
      )
    ).toEqual({ words: 'Paid', amountCents: 2500 });
  });

  it('prints no figure for a waived entry, which nobody owes or paid', () => {
    expect(
      moneyFor(
        [
          makeClass({
            id: 'c-free',
            paymentStatus: PaymentStatus.WAIVED,
            rawPaymentStatus: PaymentStatus.WAIVED,
            paymentMethod: 'waived',
            fee: 25,
          }),
        ],
        PaymentStatus.WAIVED
      )
    ).toEqual({ words: 'Free entry', amountCents: null });
  });
});
