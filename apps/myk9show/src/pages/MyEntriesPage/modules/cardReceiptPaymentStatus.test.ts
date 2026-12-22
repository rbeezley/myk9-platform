/**
 * MYK9-3325 Codex round 1: when the card-derived receipt may say nothing is
 * owed. Debt in the balance wins over the order's status, an unresolved
 * move-up claims nothing settled, and an open waitlist offer keeps the
 * pending colour.
 */
import { describe, expect, it } from 'vitest';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import type { EntryClass, MyEntry } from './my-entries-types';
import { cardReceiptPaymentStatus } from './orderReceiptMoney';

function waitingClass(overrides: Partial<EntryClass> = {}): EntryClass {
  return makeClass({
    id: 'c-wait',
    classId: 'class-wait',
    entryStatus: EntryStatus.WAITLIST,
    paymentStatus: PaymentStatus.PENDING,
    rawPaymentStatus: PaymentStatus.PENDING,
    paymentMethod: 'online',
    fee: 30,
    ...overrides,
  });
}

function orderOf(classes: EntryClass[], paymentStatus: PaymentStatus): MyEntry {
  const [order] = toOrders([
    makeRow({
      entryStatus: classes[0].entryStatus ?? EntryStatus.ACCEPTED,
      paymentStatus,
      paymentMethod: classes[0].paymentMethod ?? null,
      totalFee: classes.reduce((sum, cls) => sum + cls.fee, 0),
      classes,
    }),
  ]);
  return order;
}

function withBalance(order: MyEntry, balance: Partial<NonNullable<MyEntry['balance']>>): MyEntry {
  return {
    ...order,
    balance: {
      ...(order.balance as NonNullable<MyEntry['balance']>),
      ...balance,
    },
  };
}

describe('cardReceiptPaymentStatus (MYK9-3325)', () => {
  it('says nothing due for a waitlisted-only order with nothing paid', () => {
    expect(
      cardReceiptPaymentStatus(orderOf([waitingClass()], PaymentStatus.PENDING), false)
    ).toEqual({ label: 'Waitlisted · Nothing due now', tone: 'paid' });
  });

  it('says Pending when the balance still owes, even on an order marked paid', () => {
    // A past show's pending row leaves the pay prompts but stays in the
    // balance; that debt is still owed.
    const order = withBalance(
      orderOf(
        [makeClass({ rawPaymentStatus: PaymentStatus.PAID_ONLINE })],
        PaymentStatus.PAID_ONLINE
      ),
      { onlineDueCents: 2500 }
    );
    expect(cardReceiptPaymentStatus(order, true)).toEqual({ label: 'Pending', tone: 'pending' });
  });

  it('says Pending for cash still owed at the show', () => {
    const order = withBalance(orderOf([waitingClass()], PaymentStatus.PENDING), {
      payAtShowDueCents: 2000,
    });
    expect(cardReceiptPaymentStatus(order, false)).toEqual({ label: 'Pending', tone: 'pending' });
  });

  // A move-up destination row whose source row has not replicated: its money
  // root (the row it moved from) is missing, so nobody can vouch for its fee.
  function orphanedMoveUp(): EntryClass {
    return makeClass({
      id: 'c-moved-to',
      classId: 'class-moved-to',
      movedFromEntryId: 'c-not-replicated',
      paymentStatus: PaymentStatus.PENDING,
      rawPaymentStatus: PaymentStatus.PENDING,
      fee: 0,
    });
  }

  it('claims nothing paid beside a move-up whose money root is missing', () => {
    const order = orderOf(
      [makeClass({ rawPaymentStatus: PaymentStatus.PAID_ONLINE }), orphanedMoveUp()],
      PaymentStatus.PAID_ONLINE
    );
    expect(order.balance?.moneyRootUnresolved).toBe(true);
    expect(cardReceiptPaymentStatus(order, true)).toEqual({ label: 'Pending', tone: 'pending' });
  });

  it('claims nothing settled when every money root is missing', () => {
    const order = orderOf([orphanedMoveUp()], PaymentStatus.PAID_ONLINE);
    expect(order.balance).toBeFalsy();
    expect(cardReceiptPaymentStatus(order, true)).toEqual({ label: 'Pending', tone: 'pending' });
  });

  it('keeps the pending colour for an open waitlist offer', () => {
    const order = orderOf([waitingClass({ isOpenWaitlistOffer: true })], PaymentStatus.PENDING);
    expect(cardReceiptPaymentStatus(order, false)).toEqual({
      label: 'Payment needed',
      tone: 'pending',
    });
  });
});
