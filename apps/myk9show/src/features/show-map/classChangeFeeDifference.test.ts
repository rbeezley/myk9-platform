import { describe, expect, it } from 'vitest';
import {
  classChangeFeeDifference,
  effectiveClassFee,
  entryFeeTier,
  entryJuniorFeeDeclared,
  exhibitorFeeDifferenceText,
  secretaryFeeDifferenceText,
} from './classChangeFeeDifference';

describe('classChangeFeeDifference', () => {
  it('a dearer class: the exhibitor owes the club the difference', () => {
    expect(classChangeFeeDifference(30, 35)).toEqual({ kind: 'exhibitor-owes', amount: 5 });
  });

  it('a cheaper class: the club owes the exhibitor the difference', () => {
    expect(classChangeFeeDifference(35, 27.5)).toEqual({ kind: 'club-owes', amount: 7.5 });
  });

  it('the same fee: nothing is owed', () => {
    expect(classChangeFeeDifference(30, 30)).toEqual({ kind: 'none', amount: 0 });
  });

  it('an unknown fee on either side is unknown, never $0', () => {
    expect(classChangeFeeDifference(null, 30)).toBeNull();
    expect(classChangeFeeDifference(30, undefined)).toBeNull();
    expect(classChangeFeeDifference(undefined, null)).toBeNull();
  });

  it('rounds to the cent', () => {
    expect(classChangeFeeDifference(10.1, 10.3)).toEqual({ kind: 'exhibitor-owes', amount: 0.2 });
  });
});

// Rows from the SHARED CASES in supabase/tests/myk9_1931_class_fee_wins_test.sql.
const SHOW = { preEntryFee: 25, dayOfShowFee: 30, juniorHandlerFee: 15 };
const PRE = { isDayOfShow: false, chargeJuniorFee: false };
const DAY_OF = { isDayOfShow: true, chargeJuniorFee: false };
const JUNIOR = { isDayOfShow: false, chargeJuniorFee: true };

describe('effectiveClassFee (the MYK9-1931 matrix, priced by the entry tier)', () => {
  it.each([
    ['show fee only', SHOW, null, PRE, 25],
    ['show fee only, day-of', SHOW, null, DAY_OF, 30],
    ['class fee set', SHOW, 40, PRE, 40],
    ['class fee set, day-of adds the show surcharge', SHOW, 40, DAY_OF, 45],
    ['class fee zero is the show fee', SHOW, 0, PRE, 25],
    [
      'day-of fee below pre-entry adds nothing to a class fee',
      { ...SHOW, dayOfShowFee: 20 },
      40,
      DAY_OF,
      40,
    ],
    [
      'day-of fee below pre-entry still prices a class without a fee',
      { ...SHOW, dayOfShowFee: 20 },
      null,
      DAY_OF,
      20,
    ],
    [
      'no show fee, class fee',
      { preEntryFee: null, dayOfShowFee: null, juniorHandlerFee: null },
      28,
      PRE,
      28,
    ],
    ['junior in a dearer class', SHOW, 40, JUNIOR, 15],
    ['junior in a class without a fee', SHOW, null, JUNIOR, 15],
    ['junior fee not requested in a dearer class', SHOW, 40, PRE, 40],
  ])('%s', (_label, show, classFee, tier, expected) => {
    expect(effectiveClassFee(show, classFee, tier)).toBe(expected);
  });

  it('an unpriced class is unknown, not free', () => {
    const noFees = { preEntryFee: null, dayOfShowFee: null, juniorHandlerFee: null };
    expect(effectiveClassFee(noFees, null, PRE)).toBeNull();
    expect(effectiveClassFee({ ...noFees, preEntryFee: 0 }, undefined, PRE)).toBeNull();
  });

  it('an unknown show or tier is unknown', () => {
    expect(effectiveClassFee(null, 40, PRE)).toBeNull();
    expect(effectiveClassFee(SHOW, 40, null)).toBeNull();
  });
});

describe('a class change priced by the entry tier', () => {
  const diff = (fromFee: number | null, toFee: number | null, tier: typeof PRE) =>
    classChangeFeeDifference(
      effectiveClassFee({ ...SHOW, dayOfShowFee: 20 }, fromFee, tier),
      effectiveClassFee({ ...SHOW, dayOfShowFee: 20 }, toFee, tier)
    );

  it('a day-of entrant moving from a show-priced class to a $40 class owes $20', () => {
    // $25 pre-entry, $20 day-of: the show-priced class charged $20 day-of; the
    // $40 class charges $40 (a day-of fee below pre-entry adds no surcharge).
    expect(diff(null, 40, DAY_OF)).toEqual({ kind: 'exhibitor-owes', amount: 20 });
  });

  it('a junior on both sides owes nothing', () => {
    expect(diff(null, 40, JUNIOR)).toEqual({ kind: 'none', amount: 0 });
  });

  it('a junior moving into a cheaper class than the junior fee is owed the difference', () => {
    expect(diff(null, 10, JUNIOR)).toEqual({ kind: 'club-owes', amount: 5 });
  });
});

describe('entryFeeTier', () => {
  it('prices an undeclared entry by its own day-of flag, without the junior fee', () => {
    expect(entryFeeTier(true, false)).toEqual({ isDayOfShow: true, chargeJuniorFee: false });
    expect(entryFeeTier(false, false)).toEqual({ isDayOfShow: false, chargeJuniorFee: false });
  });

  it('is unknown when either flag is unknown, or the junior fee was declared', () => {
    expect(entryFeeTier(undefined, false)).toBeNull();
    expect(entryFeeTier(null, false)).toBeNull();
    expect(entryFeeTier(false, undefined)).toBeNull();
    expect(entryFeeTier(false, true)).toBeNull();
  });
});

describe('entryJuniorFeeDeclared', () => {
  it('reads the entry, and the entry it was moved from', () => {
    expect(entryJuniorFeeDeclared({ e1: false }, 'e1', null)).toBe(false);
    expect(entryJuniorFeeDeclared({ e1: true }, 'e1', null)).toBe(true);
    expect(entryJuniorFeeDeclared({ e2: false, e1: true }, 'e2', 'e1')).toBe(true);
  });

  it('is unknown when a row was not read', () => {
    expect(entryJuniorFeeDeclared(undefined, 'e1', null)).toBeUndefined();
    expect(entryJuniorFeeDeclared({}, 'e1', null)).toBeUndefined();
    expect(entryJuniorFeeDeclared({ e2: false }, 'e2', 'e1')).toBeUndefined();
  });
});

describe('fee difference wording', () => {
  it('speaks to the exhibitor', () => {
    expect(exhibitorFeeDifferenceText({ kind: 'exhibitor-owes', amount: 5 })).toBe(
      'You owe the club $5.00'
    );
    expect(exhibitorFeeDifferenceText({ kind: 'club-owes', amount: 5 })).toBe(
      'The club owes you $5.00'
    );
  });

  it('speaks to the secretary', () => {
    expect(secretaryFeeDifferenceText({ kind: 'exhibitor-owes', amount: 5 })).toBe(
      'Exhibitor owes the club $5.00'
    );
    expect(secretaryFeeDifferenceText({ kind: 'club-owes', amount: 5 })).toBe(
      'The club owes the exhibitor $5.00'
    );
  });

  it('says nothing when the fees match or a fee is unknown', () => {
    expect(exhibitorFeeDifferenceText({ kind: 'none', amount: 0 })).toBeNull();
    expect(exhibitorFeeDifferenceText(null)).toBeNull();
    expect(secretaryFeeDifferenceText({ kind: 'none', amount: 0 })).toBeNull();
    expect(secretaryFeeDifferenceText(null)).toBeNull();
  });
});
