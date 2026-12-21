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
  it('reads "Nothing due now" for a waitlisted order with nothing paid', () => {
    expect(moneyFor([waitingClass()])).toBe('Waitlisted · Nothing due now');
  });

  it('quotes cash still owed as pay at the show, with the amount actually owed', () => {
    // The waitlisted $30 class owes nothing, so the words quote the $20 cash
    // fee alone, never the $50 order total.
    expect(moneyFor([cashOwedClass(), waitingClass()])).toBe('$20.00 to pay at the show');
  });

  it('quotes a check still owed the same way', () => {
    expect(moneyFor([cashOwedClass({ paymentMethod: 'check' })])).toBe('$20.00 to pay at the show');
  });

  it('keeps the paid half beside a cash fee still owed', () => {
    expect(
      moneyFor([
        makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_ONLINE, fee: 25 }),
        cashOwedClass(),
      ])
    ).toBe('$25.00 paid · $20.00 to pay at the show');
  });

  it('says Paid beside a paid row and a waitlisted one', () => {
    expect(
      moneyFor(
        [
          makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_ONLINE, fee: 25 }),
          waitingClass(),
        ],
        PaymentStatus.PAID_ONLINE
      )
    ).toBe('Paid · Waitlist: nothing due now');
  });

  it('says Paid for a fully paid order', () => {
    expect(
      moneyFor(
        [makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_BY_CHECK, fee: 25 })],
        PaymentStatus.PAID_BY_CHECK
      )
    ).toBe('Paid');
  });

  it('says Free entry for a waived entry', () => {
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
    ).toBe('Free entry');
  });

  // Review round 1: a desk-paid row on a registration that still owes is
  // shown as pending on purpose, so the balance already counts it as owed.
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
    ).toBe('$45.00 to pay at the show');
  });

  // Review round 2: a withdrawn desk-paid row the balance does not count.
  it('says Paid for a withdrawn desk-paid order with nothing owed', () => {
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
    ).toBe('Paid');
  });

  it('never names a deleted row as paid beside money still owed', () => {
    expect(
      moneyFor([
        makeClass({
          id: 'c-deleted',
          rawPaymentStatus: PaymentStatus.PAID_ONLINE,
          deletedAt: '2026-09-03T00:00:00Z',
          fee: 30,
        }),
        cashOwedClass(),
      ])
    ).toBe('$20.00 to pay at the show');
  });

  it('never names a partly refunded fee as paid beside money still owed', () => {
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
    ).toBe('$20.00 due');
  });

  // Review round 3: a cancelled show's refund folds the shown status to
  // refunded while the row's own status still says paid.
  it('says Refunded for a refunded order whose rows still carry their paid status', () => {
    expect(
      moneyFor(
        [
          makeClass({
            id: 'c-cancelled',
            paymentStatus: PaymentStatus.REFUNDED,
            rawPaymentStatus: PaymentStatus.PAID_ONLINE,
            fee: 25,
          }),
        ],
        PaymentStatus.REFUNDED
      )
    ).toBe('Refunded');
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
    ).toBe('Waitlisted · Nothing due now');
  });

  it('says payment needed for an open waitlist offer', () => {
    expect(moneyFor([waitingClass({ isOpenWaitlistOffer: true })])).toBe('Payment needed');
  });
});
