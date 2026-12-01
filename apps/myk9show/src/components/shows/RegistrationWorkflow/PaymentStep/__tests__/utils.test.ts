/**
 * Tests for PaymentStep fee calculation.
 *
 * Covers the two regressions fixed during the 2026-04-23 entries-wizard harden:
 * - A legitimately-free class (fee === 0) must not silently fall back to $25
 * - show.startDate in YYYY-MM-DD must parse as local midnight so the day-of-show
 *   tier doesn't trigger a day early in negative timezones
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  getShowEntryFee,
  calculateTotalFees,
  getEffectivePaymentMethod,
  isDeskMethodAllowed,
  type DeskGrants,
  type ShowFeeInfo,
} from '../utils';
import type { ClassSelectionData, PaymentMethod } from '@/types/show-registration-types';

describe('getShowEntryFee — zero-fee handling', () => {
  it('returns 0 (not $25) when classEntryFee is explicitly 0 and no show info', () => {
    expect(getShowEntryFee(undefined, 0)).toBe(0);
  });

  it('returns $25 default when classEntryFee is undefined and no show info', () => {
    expect(getShowEntryFee(undefined, undefined)).toBe(25);
  });

  it('respects a $0 show pre-entry fee', () => {
    const show: ShowFeeInfo = {
      startDate: '2099-01-01',
      preEntryFee: '$0',
    };
    expect(getShowEntryFee(show, undefined)).toBe(0);
    // A class fee of 0 is no fee of its own: the show's $0 (MYK9-1931).
    expect(getShowEntryFee(show, 0)).toBe(0);
  });

  // MYK9-1931: a class's own fee wins over the show's, even a free show's.
  it("charges a class's own fee over the show's pre-entry fee", () => {
    const show: ShowFeeInfo = { startDate: '2099-01-01', preEntryFee: '$0' };
    expect(getShowEntryFee(show, 25)).toBe(25);
  });

  it('falls through to class fee when show fees parse to NaN', () => {
    const show: ShowFeeInfo = {
      startDate: '2099-01-01',
      preEntryFee: 'free',
    };
    expect(getShowEntryFee(show, 0)).toBe(0);
  });
});

describe('getShowEntryFee — timezone-safe date comparison', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('treats "YYYY-MM-DD" startDate as local midnight, not UTC', () => {
    // Simulate a negative timezone (e.g. America/Los_Angeles) where
    // `new Date("2026-05-01")` would be 2026-04-30T17:00 local. Without the
    // local-midnight fix, that would make a show "in the past" a day early.
    // We stub `Date` to run as if "today" is 2026-04-30T23:00 local.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 3, 30, 23, 0, 0)); // month is 0-indexed: April 30

    const show: ShowFeeInfo = {
      startDate: '2026-05-01',
      preEntryFee: '$25',
      dayOfShowFee: '$40',
    };

    // On 2026-04-30 local, show hasn't started yet → pre-entry fee ($25)
    // If the bug were present, showStart would parse as 2026-05-01T00:00 UTC =
    // 2026-04-30T17:00 local, and `now >= showStart` would be true → $40.
    expect(getShowEntryFee(show)).toBe(25);
  });

  it('falls back to the pre-entry fee when the day-of fee is unset (stored as 0.00)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-01T09:00:00'));

    // Leaving "Day-of-Show Fee" blank in the creation wizard persists "0.00",
    // not NULL. Treating that as a real $0 tier prices every day-of entry free
    // and stores it `payment_status: paid`, so nothing downstream flags it.
    const show: ShowFeeInfo = {
      startDate: '2026-05-01',
      preEntryFee: '$30',
      dayOfShowFee: '0.00',
    };

    expect(getShowEntryFee(show)).toBe(30);
  });

  it('still applies a day-of fee that is genuinely lower than the pre-entry fee', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-01T09:00:00'));

    const show: ShowFeeInfo = {
      startDate: '2026-05-01',
      preEntryFee: '$30',
      dayOfShowFee: '$10',
    };

    // Only zero is treated as "no day-of tier" -- any positive amount wins.
    expect(getShowEntryFee(show)).toBe(10);
  });

  it('triggers day-of-show fee on the actual start date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 4, 1, 9, 0, 0)); // May 1, 2026 at 9am local

    const show: ShowFeeInfo = {
      startDate: '2026-05-01',
      preEntryFee: '$25',
      dayOfShowFee: '$40',
    };

    expect(getShowEntryFee(show)).toBe(40);
  });
});

// Fixtures shared by calculateTotalFees tests
const DOG_ID = 'dog-1';
const CLASS_ID = 'class-1';
const dog = { id: DOG_ID, name: 'Ace' };
// No fee of its own: the class charges the show's fee (MYK9-1931).
const classObj = { id: CLASS_ID };
const selection: ClassSelectionData = {
  dogId: DOG_ID,
  trialId: 'trial-1',
  selectedClasses: [{ classId: CLASS_ID }],
};

describe('calculateTotalFees — isFree gate (total <= 0 → payment method optional)', () => {
  it('returns total 0 when show pre-entry fee is $0', () => {
    const freeShow: ShowFeeInfo = { preEntryFee: '$0', startDate: '2099-01-01' };
    const result = calculateTotalFees([DOG_ID], [selection], [dog], [classObj], freeShow);
    expect(result.total).toBe(0);
  });

  it('returns total > 0 when show pre-entry fee is $25', () => {
    const paidShow: ShowFeeInfo = { preEntryFee: '$25', startDate: '2099-01-01' };
    const result = calculateTotalFees([DOG_ID], [selection], [dog], [classObj], paidShow);
    expect(result.total).toBeGreaterThan(0);
  });

  it('returns total 0 when no dogs selected', () => {
    const result = calculateTotalFees([], [], [], []);
    expect(result.total).toBe(0);
  });
});

describe('calculateTotalFees — wait-list lines are non-payable', () => {
  it('marks a selected full/wait-list class as a request with no amount due', () => {
    const result = calculateTotalFees(
      [DOG_ID],
      [selection],
      [dog],
      [classObj],
      undefined,
      new Set([CLASS_ID])
    );

    expect(result.total).toBe(0);
    expect(result.breakdown[0]?.classes[0]).toMatchObject({
      classId: CLASS_ID,
      fee: 0,
      isWaitlist: true,
    });
  });
});

describe('calculateTotalFees — multi-dog discount', () => {
  // The wizard used to subtract 10% here for 3+ entered dogs. Nothing on the
  // money path honoured it — the cart bills every line at full entry fee — so
  // the quoted total was lower than the charge. Quoting a discount the product
  // cannot apply is the defect; re-adding it needs a server-side discount
  // first (MYK9-265).
  it('does not apply an unhonored discount to three payable dogs', () => {
    const ownedDogs = [dog, { id: 'dog-2', name: 'Breeze' }, { id: 'dog-3', name: 'Comet' }];
    const selections = ownedDogs.map(ownedDog => ({ ...selection, dogId: ownedDog.id }));

    const result = calculateTotalFees(
      ownedDogs.map(ownedDog => ownedDog.id),
      selections,
      ownedDogs,
      [classObj, { id: 'class-2' }, { id: 'class-3' }]
    );

    expect(result.subtotal).toBe(75);
    expect(result.discounts).toEqual([]);
    expect(result.total).toBe(75);
  });
});

/**
 * The effective payment method, as ONE rule.
 *
 * PaymentStep derived a check/cash fallback for an unpayable card selection and
 * only wrote it back to parent state afterwards, so between those two moments
 * the entries panel quoted "Credit/Debit Card" plus a service fee while the
 * controls underneath showed Check (Codex #2210 round 5 P2). The derivation now
 * lives here and both surfaces read it.
 */
describe('getEffectivePaymentMethod', () => {
  const both = { check: true, cash: true };

  it('leaves a card selection alone when card checkout is available', () => {
    expect(
      getEffectivePaymentMethod({
        paymentMethod: 'credit_card',
        acceptedMethods: both,
        cardCheckoutAvailable: true,
      })
    ).toBe('credit_card');
  });

  it('falls back to check while card checkout is unavailable or still pending', () => {
    // `cardCheckoutAvailable` is false both while the Stripe readiness query is
    // in flight and when it resolves negative — the fallback is the same, which
    // is why the caller does not need to distinguish them here.
    expect(
      getEffectivePaymentMethod({
        paymentMethod: 'credit_card',
        acceptedMethods: both,
        cardCheckoutAvailable: false,
      })
    ).toBe('check');
  });

  it('falls back to cash when the show does not take checks', () => {
    expect(
      getEffectivePaymentMethod({
        paymentMethod: 'credit_card',
        acceptedMethods: { check: false, cash: true },
        cardCheckoutAvailable: false,
      })
    ).toBe('cash');
  });

  it('returns no method when the show takes neither check nor cash', () => {
    expect(
      getEffectivePaymentMethod({
        paymentMethod: 'credit_card',
        acceptedMethods: { check: false, cash: false },
        cardCheckoutAvailable: false,
      })
    ).toBe('');
  });

  it('never rewrites a method that is not credit_card', () => {
    for (const method of ['check', 'cash', 'secretary_paid', 'group_payment', 'waived'] as const) {
      expect(
        getEffectivePaymentMethod({
          paymentMethod: method,
          acceptedMethods: { check: false, cash: false },
          cardCheckoutAvailable: false,
        })
      ).toBe(method);
    }
  });

  it('puts a desk-only method out of force unless the grants cover it (MYK9-2520)', () => {
    const resolve = (paymentMethod: PaymentMethod, deskGrants: DeskGrants) =>
      getEffectivePaymentMethod({
        paymentMethod,
        acceptedMethods: both,
        cardCheckoutAvailable: false,
        deskGrants,
      });
    const none = { onThisShow: false, canMarkPayment: false, canOverrideFees: false };
    for (const method of ['secretary_paid', 'group_payment', 'waived'] as const) {
      expect(resolve(method, none)).toBe('');
    }
    const all = { onThisShow: true, canMarkPayment: true, canOverrideFees: true };
    for (const method of ['secretary_paid', 'group_payment', 'waived'] as const) {
      expect(resolve(method, all)).toBe(method);
    }
    expect(resolve('check', none)).toBe('check');
    expect(resolve('cash', none)).toBe('cash');
  });

  it('leaves an unset method unset', () => {
    expect(
      getEffectivePaymentMethod({
        paymentMethod: '',
        acceptedMethods: both,
        cardCheckoutAvailable: false,
      })
    ).toBe('');
  });
});

describe('getShowEntryFee — the day-of-show tier is the registry bucket (MYK9-642)', () => {
  // The exact show from the MYK9-642 reproduction: pre-entry $30, day-of $35,
  // entries closed 2026-09-10, show ran 2026-09-17.
  const SHOW: ShowFeeInfo = {
    preEntryFee: '30.00',
    dayOfShowFee: '35.00',
    startDate: '2026-09-17T00:00:00+00:00',
    entryCloseDate: '2026-09-10T00:00:00+00:00',
    entryWindowTimezone: 'America/New_York',
  };

  /** Noon in New York, so no zone flips the calendar day under the test. */
  const noonEastern = (isoDate: string) => new Date(`${isoDate}T16:00:00Z`);

  afterEach(() => {
    vi.useRealTimers();
  });

  function at(isoDate: string): void {
    vi.useFakeTimers();
    vi.setSystemTime(noonEastern(isoDate));
  }

  it('charges the day-of fee on show day', () => {
    at('2026-09-17');
    expect(getShowEntryFee(SHOW)).toBe(35);
  });

  it('charges the day-of fee once the pre-entry deadline has passed', () => {
    // UKC: "Pre-entries must be submitted by a specific date." An entry the
    // secretary takes after that date is not a pre-entry, so it is not priced
    // as one either. This is the case that was $30 before MYK9-642.
    at('2026-09-11');
    expect(getShowEntryFee(SHOW)).toBe(35);
  });

  it('still charges the pre-entry fee on the close date itself', () => {
    at('2026-09-10');
    expect(getShowEntryFee(SHOW)).toBe(30);
  });

  it('still charges the pre-entry fee while entries are open', () => {
    at('2026-09-01');
    expect(getShowEntryFee(SHOW)).toBe(30);
  });
});

describe('getShowEntryFee — the show zone decides the tier (MYK9-642 round 1, J-F1)', () => {
  // The live "Heartland UKC Nosework Trial" shape: a Central-time show whose
  // start date has arrived in America/New_York but not in America/Chicago.
  const HEARTLAND: ShowFeeInfo = {
    preEntryFee: '30.00',
    dayOfShowFee: '35.00',
    startDate: '2026-11-07T00:00:00+00:00',
    entryCloseDate: '2026-12-01T00:00:00+00:00',
    entryWindowTimezone: 'America/Chicago',
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it("charges the pre-entry fee at 23:30 the evening before, in the show's own zone", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-07T05:30:00Z'));
    // `submit_show_entries` computes 30.00 for this instant; quoting 35 here
    // would put the receipt an entire tier above what the server stores.
    expect(getShowEntryFee(HEARTLAND)).toBe(30);
  });

  it('charges the day-of fee with the America/New_York fallback — what the bug produced', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-07T05:30:00Z'));
    expect(getShowEntryFee({ ...HEARTLAND, entryWindowTimezone: 'America/New_York' })).toBe(35);
  });
});

describe('isDeskMethodAllowed (MYK9-2520)', () => {
  const grants = (over: Partial<DeskGrants>): DeskGrants => ({
    onThisShow: true,
    canMarkPayment: false,
    canOverrideFees: false,
    ...over,
  });

  it('paid-at-desk and group payment need mark_payment on this show', () => {
    for (const method of ['secretary_paid', 'group_payment'] as const) {
      expect(isDeskMethodAllowed(method, grants({ canMarkPayment: true }))).toBe(true);
      expect(isDeskMethodAllowed(method, grants({ canOverrideFees: true }))).toBe(false);
      expect(isDeskMethodAllowed(method, grants({ canMarkPayment: true, onThisShow: false }))).toBe(
        false
      );
    }
  });

  it('a free entry needs override_fees on this show', () => {
    expect(isDeskMethodAllowed('waived', grants({ canOverrideFees: true }))).toBe(true);
    expect(isDeskMethodAllowed('waived', grants({ canMarkPayment: true }))).toBe(false);
    expect(
      isDeskMethodAllowed('waived', grants({ canOverrideFees: true, onThisShow: false }))
    ).toBe(false);
  });

  it('every other method, and an unset one, is allowed to anyone', () => {
    const none = grants({ onThisShow: false });
    for (const method of ['credit_card', 'check', 'cash', 'form_money', ''] as const) {
      expect(isDeskMethodAllowed(method, none)).toBe(true);
    }
  });
});
