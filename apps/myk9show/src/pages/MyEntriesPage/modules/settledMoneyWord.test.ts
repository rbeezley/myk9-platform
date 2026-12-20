import { describe, expect, it } from 'vitest';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import type { EntryClass } from './my-entries-types';
import {
  deriveSettledMoneyWord,
  isUnpaidWaitlisted,
  unpaidWaitlistedIds,
} from './settledMoneyWord';

function waitingClass(overrides: Partial<EntryClass> = {}): EntryClass {
  return makeClass({
    id: 'c-wait',
    classId: 'class-wait',
    entryStatus: EntryStatus.WAITLIST,
    paymentStatus: PaymentStatus.PENDING,
    rawPaymentStatus: PaymentStatus.PENDING,
    fee: 30,
    ...overrides,
  });
}

function wordFor(classes: EntryClass[]) {
  return deriveSettledMoneyWord(
    toOrders([
      makeRow({
        entryStatus: classes[0].entryStatus ?? EntryStatus.ACCEPTED,
        paymentStatus: classes[0].paymentStatus ?? PaymentStatus.PENDING,
        classes,
      }),
    ])
  );
}

describe('deriveSettledMoneyWord (MYK9-3287)', () => {
  it('never says Paid for a waitlisted class with no payment behind it', () => {
    expect(wordFor([waitingClass()])).toBe('waitlisted');
  });

  it('keeps Paid for the paid classes beside a waitlisted one', () => {
    expect(
      wordFor([
        makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_ONLINE }),
        waitingClass(),
      ])
    ).toBe('paid-and-waitlisted');
  });

  it('says payment needed for an open waitlist offer, whatever else is paid', () => {
    expect(
      wordFor([
        makeClass({ id: 'c-paid', rawPaymentStatus: PaymentStatus.PAID_ONLINE }),
        makeClass({
          id: 'c-offer',
          entryStatus: EntryStatus.PENDING,
          paymentStatus: PaymentStatus.PENDING,
          isOpenWaitlistOffer: true,
        }),
      ])
    ).toBe('payment-needed');
  });

  it('says Paid when every class was paid', () => {
    expect(
      wordFor([
        makeClass({ id: 'a', rawPaymentStatus: PaymentStatus.PAID_ONLINE }),
        makeClass({ id: 'b', classId: 'class-2', rawPaymentStatus: PaymentStatus.PAID_BY_CHECK }),
      ])
    ).toBe('paid');
  });

  it('counts a waitlisted class that was already paid as paid', () => {
    expect(wordFor([waitingClass({ rawPaymentStatus: PaymentStatus.PAID_ONLINE })])).toBe('paid');
  });

  it('says Free entry when every fee was waived, and Paid when waived sits beside paid', () => {
    const waived = makeClass({
      id: 'w',
      paymentStatus: PaymentStatus.WAIVED,
      rawPaymentStatus: PaymentStatus.WAIVED,
      fee: 0,
    });
    expect(wordFor([waived])).toBe('free');
    expect(
      wordFor([
        waived,
        makeClass({ id: 'p', classId: 'class-2', rawPaymentStatus: PaymentStatus.PAID_ONLINE }),
      ])
    ).toBe('paid');
  });

  it('says nothing is due, not Paid, when no row shows a payment', () => {
    expect(
      wordFor([
        makeClass({
          paymentStatus: PaymentStatus.PENDING,
          rawPaymentStatus: PaymentStatus.PENDING,
          fee: 0,
        }),
      ])
    ).toBe('nothing-due');
  });

  it('reads the row status, not the folded display status, for evidence', () => {
    // A sibling's balance can fold a paid row's DISPLAY status to pending (MYK9-495).
    expect(
      wordFor([
        makeClass({
          paymentStatus: PaymentStatus.PENDING,
          rawPaymentStatus: PaymentStatus.PAID_ONLINE,
        }),
      ])
    ).toBe('paid');
  });

  it('reads a move-up destination through the paid row it moved from', () => {
    expect(
      wordFor([
        makeClass({
          id: 'c-origin',
          entryStatus: EntryStatus.MOVED,
          status: 'moved',
          paymentStatus: PaymentStatus.PAID_ONLINE,
          rawPaymentStatus: PaymentStatus.PAID_ONLINE,
        }),
        makeClass({
          id: 'c-dest',
          classId: 'class-2',
          movedFromEntryId: 'c-origin',
          fee: 0,
          paymentStatus: PaymentStatus.PENDING,
          rawPaymentStatus: PaymentStatus.PENDING,
        }),
      ])
    ).toBe('paid');
  });

  it('keeps a paid dog that was later withdrawn reading as paid', () => {
    expect(
      wordFor([
        makeClass({
          entryStatus: EntryStatus.CANCELLED,
          status: 'withdrawn',
          rawPaymentStatus: PaymentStatus.PAID_ONLINE,
        }),
      ])
    ).toBe('paid');
  });
});

describe('isUnpaidWaitlisted', () => {
  it('is false for an open offer row, a waived row and a paid row', () => {
    expect(isUnpaidWaitlisted(waitingClass({ isOpenWaitlistOffer: true }))).toBe(false);
    expect(isUnpaidWaitlisted(waitingClass({ rawPaymentStatus: PaymentStatus.WAIVED }))).toBe(
      false
    );
    expect(isUnpaidWaitlisted(waitingClass({ rawPaymentStatus: PaymentStatus.PAID_BY_CASH }))).toBe(
      false
    );
    expect(isUnpaidWaitlisted(waitingClass())).toBe(true);
  });
});

describe('unpaidWaitlistedIds', () => {
  it('reads a waitlisted move-up destination through its paid origin', () => {
    const origin = makeClass({
      id: 'c-origin',
      entryStatus: EntryStatus.MOVED,
      status: 'moved',
      paymentStatus: PaymentStatus.PAID_ONLINE,
      rawPaymentStatus: PaymentStatus.PAID_ONLINE,
    });
    const dest = waitingClass({ id: 'c-dest', movedFromEntryId: 'c-origin', fee: 0 });
    const orders = toOrders([
      makeRow({ entryStatus: EntryStatus.WAITLIST, classes: [origin, dest] }),
    ]);
    expect(unpaidWaitlistedIds(orders).has('c-dest')).toBe(false);
    expect(deriveSettledMoneyWord(orders)).toBe('paid');
  });

  it('names an unpaid waitlisted row', () => {
    const orders = toOrders([
      makeRow({ entryStatus: EntryStatus.WAITLIST, classes: [waitingClass()] }),
    ]);
    expect([...unpaidWaitlistedIds(orders)]).toEqual(['c-wait']);
  });
});
