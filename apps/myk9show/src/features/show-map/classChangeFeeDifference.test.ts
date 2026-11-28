import { describe, expect, it } from 'vitest';
import {
  classChangeFeeDifference,
  effectiveClassFee,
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

describe('effectiveClassFee (the MYK9-1931 rule)', () => {
  it("a class's own fee wins over the show's fee", () => {
    expect(effectiveClassFee(30, 40)).toBe(40);
  });

  it("a class with no fee of its own (or 0) charges the show's fee", () => {
    expect(effectiveClassFee(30, null)).toBe(30);
    expect(effectiveClassFee(30, 0)).toBe(30);
  });

  it('no fee anywhere is unknown, not free', () => {
    expect(effectiveClassFee(null, null)).toBeNull();
    expect(effectiveClassFee(0, undefined)).toBeNull();
  });

  it('an unknown show fee still knows a class that has its own fee', () => {
    expect(effectiveClassFee(undefined, 35)).toBe(35);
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
