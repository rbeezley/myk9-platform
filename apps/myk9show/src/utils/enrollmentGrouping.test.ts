import { describe, it, expect } from 'vitest';
import { groupEntriesByEnrollment } from './enrollmentGrouping';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';

const base: EntryManagementEntry = {
  id: '',
  registrationId: '',
  entryNumber: '',
  showId: 'show-1',
  dogId: 'dog-1',
  dogName: 'Bravo',
  ownerName: 'Test',
  ownerEmail: '',
  handlerName: 'Alice',
  classes: [],
  totalFee: 10,
  paidAmount: 10,
  entryStatus: EntryStatus.ACCEPTED,
  paymentStatus: PaymentStatus.PAID_ONLINE,
  submittedAt: new Date(),
  lastUpdated: new Date(),
};

describe('groupEntriesByEnrollment', () => {
  it('bills a move-up once, from the row that holds the money (MYK9-639)', () => {
    // Two rows can never share a payment intent in reality: the destination of a
    // move-up is created money-neutral and `trg_entries_protect_payment_fields_insert`
    // makes a copied `stripe_payment_intent_id` impossible. So the pair is
    // grouped by the ENROLLMENT they share, the superseded row is dropped, and
    // the surviving run takes its $35 from the source it points at.
    const groups = groupEntriesByEnrollment([
      {
        ...base,
        id: 'source-moved',
        registrationId: '',
        stripePaymentIntentId: 'pi_1',
        totalFee: 35,
        paidAmount: 35,
        entryStatus: EntryStatus.MOVED,
      },
      {
        ...base,
        id: 'destination',
        registrationId: '',
        stripePaymentIntentId: 'pi_1',
        totalFee: 0,
        paidAmount: 0,
        entryStatus: EntryStatus.ACCEPTED,
        movedFromEntryId: 'source-moved',
      },
    ]);

    expect(groups).toHaveLength(1);
    // Not $70 (both halves) and not $0 (the money-neutral destination's own
    // figures) — the one fee the exhibitor actually paid.
    expect(groups[0]?.totalAmount).toBe(35);
    expect(groups[0]?.paidAmount).toBe(35);
    // One line on the card: the dog runs once.
    expect(groups[0]?.entries.map(entry => entry.id)).toEqual(['destination']);
  });

  it('groups entries sharing a registrationId into one group', () => {
    const entries: EntryManagementEntry[] = [
      { ...base, id: 'e1', registrationId: 'reg-1', dogId: 'dog-1', dogName: 'Bravo' },
      { ...base, id: 'e2', registrationId: 'reg-1', dogId: 'dog-1', dogName: 'Bravo' },
      { ...base, id: 'e3', registrationId: 'reg-1', dogId: 'dog-2', dogName: 'Charlie' },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups).toHaveLength(1);
    expect(groups[0].enrollmentId).toBe('reg-1');
    expect(groups[0].entries).toHaveLength(3);
  });

  it('creates separate groups for different registrationIds', () => {
    const entries: EntryManagementEntry[] = [
      { ...base, id: 'e1', registrationId: 'reg-1' },
      { ...base, id: 'e2', registrationId: 'reg-2' },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups).toHaveLength(2);
  });

  // Webhook-created online entries have no registrationId — they must group
  // per Stripe ORDER (payment intent), never into one shared bucket where
  // unrelated exhibitors' entries mix handlers, totals, and refund status
  // (Codex P1 on PR #625).
  it('groups unregistered entries by payment intent, not into one shared bucket', () => {
    const entries: EntryManagementEntry[] = [
      { ...base, id: 'e1', registrationId: '', stripePaymentIntentId: 'pi_A', handlerName: 'Ann' },
      { ...base, id: 'e2', registrationId: '', stripePaymentIntentId: 'pi_A', handlerName: 'Ann' },
      { ...base, id: 'e3', registrationId: '', stripePaymentIntentId: 'pi_B', handlerName: 'Bob' },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups).toHaveLength(2);
    const handlers = groups.map(g => g.handlerName).sort();
    expect(handlers).toEqual(['Ann', 'Bob']);
    expect(groups.find(g => g.handlerName === 'Ann')?.entries).toHaveLength(2);
    expect(groups.every(g => g.enrollmentId === null)).toBe(true);
  });

  it('falls back to one group per entry when neither registration nor intent exists', () => {
    const entries: EntryManagementEntry[] = [
      { ...base, id: 'e1', registrationId: '' },
      { ...base, id: 'e2', registrationId: '' },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups).toHaveLength(2);
  });

  it('sums entry fees as groupTotal when enrollmentTotalAmount is absent (dollars)', () => {
    const entries: EntryManagementEntry[] = [
      { ...base, id: 'e1', registrationId: 'reg-1', totalFee: 15 },
      { ...base, id: 'e2', registrationId: 'reg-1', totalFee: 20 },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups[0].totalAmount).toBe(35);
    expect(groups[0].totalAmountUnit).toBe('dollars');
  });

  it('uses enrollmentTotalAmount when present (cents from Stripe)', () => {
    const entries: EntryManagementEntry[] = [
      { ...base, id: 'e1', registrationId: 'reg-1', totalFee: 15, enrollmentTotalAmount: 5000 },
      { ...base, id: 'e2', registrationId: 'reg-1', totalFee: 20, enrollmentTotalAmount: 5000 },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups[0].totalAmount).toBe(5000);
    expect(groups[0].totalAmountUnit).toBe('cents');
  });

  it('carries the enrollment card money in dollars, apart from desk money (MYK9-1637)', () => {
    const entries: EntryManagementEntry[] = [
      {
        ...base,
        id: 'e1',
        registrationId: 'reg-1',
        enrollmentTotalAmount: 7500,
        enrollmentPaidAmount: 25,
        enrollmentCardCoveredCents: 5000,
      },
    ];
    const [group] = groupEntriesByEnrollment(entries);
    expect(group.cardCoveredAmount).toBe(50);
    expect(group.paidAmount).toBe(25);
  });

  it('populates refund fields from the first entry in the group', () => {
    const entries: EntryManagementEntry[] = [
      {
        ...base,
        id: 'e1',
        registrationId: 'reg-1',
        enrollmentRefundAmount: 25.0,
        enrollmentRefundNotes: 'check_mailed: mailed 5/1',
        enrollmentRefundedAt: '2026-05-01T12:00:00Z',
      },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups[0].refundAmount).toBe(25.0);
    expect(groups[0].refundNotes).toBe('check_mailed: mailed 5/1');
    expect(groups[0].refundedAt).toBe('2026-05-01T12:00:00Z');
  });

  it('defaults refund fields to null when not present', () => {
    const entries: EntryManagementEntry[] = [{ ...base, id: 'e1', registrationId: 'reg-1' }];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups[0].refundAmount).toBeNull();
    expect(groups[0].refundNotes).toBeNull();
    expect(groups[0].refundedAt).toBeNull();
  });

  // Entry-level Stripe refunds (no enrollment record — the webhook checkout
  // path). One refunded entry of two must NOT mark the whole group Refunded.
  it('shows Partial Refund when only some entries in the group are refunded', () => {
    const entries: EntryManagementEntry[] = [
      {
        ...base,
        id: 'e1',
        registrationId: '',
        stripePaymentIntentId: 'pi_shared',
        paymentStatus: PaymentStatus.REFUNDED,
        refundAmount: 30,
        refundedAt: '2026-06-10T16:05:08Z',
      },
      {
        ...base,
        id: 'e2',
        registrationId: '',
        stripePaymentIntentId: 'pi_shared',
        paymentStatus: PaymentStatus.PAID_ONLINE,
      },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups[0].paymentStatus).toBe(PaymentStatus.PARTIAL_REFUND);
    expect(groups[0].refundAmount).toBe(30);
    expect(groups[0].refundedAt).toBe('2026-06-10T16:05:08Z');
  });

  it('shows Refunded when every entry in the group is refunded', () => {
    const entries: EntryManagementEntry[] = [
      {
        ...base,
        id: 'e1',
        registrationId: '',
        stripePaymentIntentId: 'pi_shared',
        paymentStatus: PaymentStatus.REFUNDED,
        refundAmount: 30,
        refundedAt: '2026-06-10T16:05:08Z',
      },
      {
        ...base,
        id: 'e2',
        registrationId: '',
        stripePaymentIntentId: 'pi_shared',
        paymentStatus: PaymentStatus.REFUNDED,
        refundAmount: 30,
        refundedAt: '2026-06-10T17:00:00Z',
      },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups[0].paymentStatus).toBe(PaymentStatus.REFUNDED);
    expect(groups[0].refundAmount).toBe(60);
  });

  // MYK9-495 round 2: the group's status was taken from whichever entry the
  // iteration happened to reach first, so one unpaid entry in a four-entry order
  // was visible or invisible depending on array order alone.
  it('derives a group status that does not depend on entry order', () => {
    const paid = (id: string): EntryManagementEntry => ({
      ...base,
      id,
      registrationId: 'reg-1',
      enrollmentPaymentStatus: PaymentStatus.PAID_BY_CHECK,
      paymentStatus: PaymentStatus.PAID_ONLINE,
      totalFee: 30,
    });
    const pendingEntry: EntryManagementEntry = {
      ...base,
      id: 'e4',
      registrationId: 'reg-1',
      enrollmentPaymentStatus: PaymentStatus.PAID_BY_CHECK,
      paymentStatus: PaymentStatus.PENDING,
      totalFee: 30,
    };
    const paidFirst = [paid('e1'), paid('e2'), paid('e3'), pendingEntry];
    const pendingFirst = [pendingEntry, paid('e1'), paid('e2'), paid('e3')];

    expect(groupEntriesByEnrollment(paidFirst)[0].paymentStatus).toBe(PaymentStatus.PENDING);
    expect(groupEntriesByEnrollment(pendingFirst)[0].paymentStatus).toBe(PaymentStatus.PENDING);
  });

  it('keeps a fully settled group settled whatever the order', () => {
    const settled = (id: string, status: PaymentStatus): EntryManagementEntry => ({
      ...base,
      id,
      registrationId: 'reg-1',
      enrollmentPaymentStatus: PaymentStatus.PAID_BY_CHECK,
      paymentStatus: status,
    });
    const entries = [settled('e1', PaymentStatus.PAID_ONLINE), settled('e2', PaymentStatus.WAIVED)];

    expect(groupEntriesByEnrollment(entries)[0].paymentStatus).toBe(PaymentStatus.PAID_BY_CHECK);
    expect(groupEntriesByEnrollment([...entries].reverse())[0].paymentStatus).toBe(
      PaymentStatus.PAID_BY_CHECK
    );
  });

  it('keeps enrollment-level refund amount when present (entry refunds do not override)', () => {
    const entries: EntryManagementEntry[] = [
      {
        ...base,
        id: 'e1',
        registrationId: 'reg-1',
        enrollmentPaymentStatus: PaymentStatus.PARTIAL_REFUND,
        enrollmentRefundAmount: 25.0,
        refundAmount: 30,
      },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups[0].refundAmount).toBe(25.0);
    expect(groups[0].paymentStatus).toBe(PaymentStatus.PARTIAL_REFUND);
  });
});

// Online (pi-grouped) groups have no enrollment record, so paidAmount must be
// summed from the entries themselves — initializing it from the (absent)
// enrollment left it 0, and EnrollmentCard then showed the full total as
// "amount due" after any partial refund (round-8 review minor).
describe('paidAmount aggregation for groups without an enrollment', () => {
  it('sums per-entry paidAmount for pi-grouped entries', () => {
    const entries: EntryManagementEntry[] = [
      {
        ...base,
        id: 'e1',
        registrationId: '',
        stripePaymentIntentId: 'pi_X',
        totalFee: 30,
        paidAmount: 30,
      },
      {
        ...base,
        id: 'e2',
        registrationId: '',
        stripePaymentIntentId: 'pi_X',
        totalFee: 30,
        paidAmount: 0,
        paymentStatus: PaymentStatus.REFUNDED,
        refundAmount: 30,
      },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups).toHaveLength(1);
    expect(groups[0].paidAmount).toBe(30);
    // MYK9-1961: the refunded entry's fee is not owed, so the form owes only e1's $30.
    expect(groups[0].totalAmount).toBe(30);
  });

  it('keeps the enrollment-level paidAmount authoritative when present', () => {
    const entries: EntryManagementEntry[] = [
      {
        ...base,
        id: 'e1',
        registrationId: 'reg-9',
        enrollmentTotalAmount: 6000,
        enrollmentPaidAmount: 60,
        paidAmount: 10,
      },
      {
        ...base,
        id: 'e2',
        registrationId: 'reg-9',
        enrollmentTotalAmount: 6000,
        enrollmentPaidAmount: 60,
        paidAmount: 10,
      },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups).toHaveLength(1);
    expect(groups[0].paidAmount).toBe(60);
  });
});

// React keys: the view keyed cards on enrollmentId ?? '__unregistered__',
// but per-intent grouping deliberately emits MULTIPLE null-enrollmentId
// groups — sibling cards shared a key, corrupting per-card state when the
// list reorders after a refund (round-11 review). Each group exposes its
// (unique) grouping key for the view to use.
describe('groupKey', () => {
  it('gives every group a unique key, including null-enrollment groups', () => {
    const entries: EntryManagementEntry[] = [
      { ...base, id: 'e1', registrationId: 'reg-1' },
      { ...base, id: 'e2', registrationId: '', stripePaymentIntentId: 'pi_A' },
      { ...base, id: 'e3', registrationId: '', stripePaymentIntentId: 'pi_B' },
      { ...base, id: 'e4', registrationId: '' },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups).toHaveLength(4);
    const keys = groups.map(g => g.groupKey);
    expect(new Set(keys).size).toBe(4);
    expect(keys).toEqual(expect.arrayContaining(['reg-1', 'pi:pi_A', 'pi:pi_B', 'entry:e4']));
  });
});

// Round-12 P2: stripe-refund-entry flips payment_status to 'refunded' for
// BOTH full and partial refunds, so "every entry refunded" is not the same
// as "all the money came back." A $20-of-$50 refund on a one-entry group
// must read Partial Refund, not Refunded.
describe('partial single-entry refunds', () => {
  it('reports PARTIAL_REFUND when refunded dollars are less than the group total', () => {
    const entries: EntryManagementEntry[] = [
      {
        ...base,
        id: 'e1',
        registrationId: '',
        stripePaymentIntentId: 'pi_P',
        totalFee: 50,
        paidAmount: 30,
        paymentStatus: PaymentStatus.REFUNDED,
        refundAmount: 20,
      },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups[0].paymentStatus).toBe(PaymentStatus.PARTIAL_REFUND);
    expect(groups[0].refundAmount).toBe(20);
  });

  it('still reports REFUNDED when the full amount came back', () => {
    const entries: EntryManagementEntry[] = [
      {
        ...base,
        id: 'e1',
        registrationId: '',
        stripePaymentIntentId: 'pi_F',
        totalFee: 50,
        paidAmount: 0,
        paymentStatus: PaymentStatus.REFUNDED,
        refundAmount: 50,
      },
    ];
    const groups = groupEntriesByEnrollment(entries);
    expect(groups[0].paymentStatus).toBe(PaymentStatus.REFUNDED);
  });
});

describe('groupEntriesByEnrollment: a wait-list offer that ran out (MYK9-3905)', () => {
  const expiredOffer: EntryManagementEntry = {
    ...base,
    id: 'expired-offer',
    registrationId: '',
    totalFee: 30,
    paidAmount: 0,
    entryStatus: EntryStatus.PENDING,
    rawEntryStatus: 'promotion-expired',
    paymentStatus: PaymentStatus.PENDING,
  };

  it('owes nothing on an expired offer with no entry form', () => {
    const [group] = groupEntriesByEnrollment([expiredOffer]);
    expect(group?.totalAmountUnit).toBe('dollars');
    expect(group?.totalAmount).toBe(0);
    expect(group?.paidAmount).toBe(0);
  });

  it('still counts money paid late on an expired offer as received', () => {
    const [group] = groupEntriesByEnrollment([
      { ...expiredOffer, paidAmount: 30, paymentStatus: PaymentStatus.PAID_ONLINE },
    ]);
    expect(group?.totalAmount).toBe(0);
    expect(group?.paidAmount).toBe(30);
  });

  it('counts the fee once the secretary has accepted the offer', () => {
    const [group] = groupEntriesByEnrollment([
      { ...expiredOffer, entryStatus: EntryStatus.ACCEPTED, rawEntryStatus: 'confirmed' },
    ]);
    expect(group?.totalAmount).toBe(30);
  });
});
