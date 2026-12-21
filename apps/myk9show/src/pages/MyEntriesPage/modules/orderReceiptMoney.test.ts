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
    // The waitlisted $30 class owes nothing, so the words quote the $20 cash
    // fee alone, never the $50 order total, and no figure sums anything.
    expect(moneyFor([cashOwedClass(), waitingClass()])).toEqual({
      words: '$20.00 to pay at the show',
      amountCents: null,
    });
  });

  it('quotes a check still owed the same way', () => {
    expect(moneyFor([cashOwedClass({ paymentMethod: 'check' })])).toEqual({
      words: '$20.00 to pay at the show',
      amountCents: null,
    });
  });

  it('keeps the paid half beside a cash fee still owed', () => {
    expect(
      moneyFor([
        makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_ONLINE, fee: 25 }),
        cashOwedClass(),
      ])
    ).toEqual({ words: '$25.00 paid · $20.00 to pay at the show', amountCents: null });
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

  // Adversarial review round 1: a desk-paid row on a registration that still
  // owes is shown as pending on purpose, so the balance already counts it as
  // owed. Adding it as paid too printed $70 on a $45 order.
  it('never states a fee as both paid and owed', () => {
    expect(
      moneyFor([
        cashOwedClass({
          id: 'c-desk',
          classId: 'class-desk',
          rawPaymentStatus: PaymentStatus.PAID_BY_CHECK,
          paymentMethod: 'check',
          fee: 25,
        }),
        cashOwedClass(),
      ])
    ).toEqual({ words: '$45.00 to pay at the show', amountCents: null });
  });

  // Adversarial review round 2: the round-1 guard dropped a desk-paid row the
  // balance does NOT count (withdrawn), so a paid order lost its figure.
  it('keeps the figure for a withdrawn desk-paid order with nothing owed', () => {
    expect(
      moneyFor([
        makeClass({
          id: 'c-desk',
          status: 'withdrawn',
          entryStatus: EntryStatus.CANCELLED,
          paymentStatus: PaymentStatus.PENDING,
          rawPaymentStatus: PaymentStatus.PAID_BY_CASH,
          paymentMethod: 'secretary_paid',
          fee: 30,
        }),
      ])
    ).toEqual({ words: 'Paid', amountCents: 3000 });
  });

  it('names a partly refunded row as paid beside what is still due', () => {
    expect(
      moneyFor([
        makeClass({
          id: 'c-part',
          paymentStatus: PaymentStatus.PARTIAL_REFUND,
          rawPaymentStatus: PaymentStatus.PARTIAL_REFUND,
          fee: 25,
        }),
        makeClass({
          id: 'c-due',
          classId: 'class-due',
          paymentStatus: PaymentStatus.PENDING,
          rawPaymentStatus: PaymentStatus.PENDING,
          paymentMethod: 'online',
          fee: 20,
        }),
      ])
    ).toEqual({ words: '$25.00 paid · $20.00 due', amountCents: null });
  });

  it('leaves refunded and deleted rows out of the figure', () => {
    expect(
      moneyFor(
        [
          makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_ONLINE, fee: 20 }),
          makeClass({
            id: 'c-refunded',
            classId: 'class-refunded',
            status: 'withdrawn',
            entryStatus: EntryStatus.CANCELLED,
            paymentStatus: PaymentStatus.REFUNDED,
            rawPaymentStatus: PaymentStatus.REFUNDED,
            fee: 25,
          }),
          makeClass({
            id: 'c-deleted',
            classId: 'class-deleted',
            rawPaymentStatus: PaymentStatus.PAID_ONLINE,
            deletedAt: '2026-09-03T00:00:00Z',
            fee: 30,
          }),
        ],
        PaymentStatus.PAID_ONLINE
      ).amountCents
    ).toBe(2000);
  });

  it('keeps a waitlisted class visible beside a refunded one', () => {
    expect(
      moneyFor(
        [
          waitingClass(),
          makeClass({
            id: 'c-refunded',
            classId: 'class-refunded',
            status: 'withdrawn',
            entryStatus: EntryStatus.CANCELLED,
            paymentStatus: PaymentStatus.REFUNDED,
            rawPaymentStatus: PaymentStatus.REFUNDED,
            fee: 25,
          }),
        ],
        PaymentStatus.REFUNDED
      )
    ).toEqual({ words: 'Waitlisted · Nothing due now', amountCents: null });
  });

  it('prints no figure beside an open waitlist offer', () => {
    expect(moneyFor([waitingClass({ isOpenWaitlistOffer: true })]).amountCents).toBeNull();
  });
});
