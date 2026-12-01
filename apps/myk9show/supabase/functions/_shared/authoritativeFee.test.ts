import { describe, it, expect } from 'vitest';
import { authoritativeEntryFeeCents } from './authoritativeFee';

// A class with no fee of its own charges the show's fee (MYK9-1931).
const base = {
  showPreEntryFee: 30,
  showDayOfShowFee: 35,
  showStartDate: '2026-07-01',
  classEntryFee: null,
  nowIso: '2026-06-15T12:00:00Z',
};

describe('authoritativeEntryFeeCents', () => {
  it('uses the pre-entry fee before the show starts', () => {
    expect(authoritativeEntryFeeCents(base)).toBe(3000);
  });

  it('switches to the day-of-show fee once the show has started', () => {
    expect(authoritativeEntryFeeCents({ ...base, nowIso: '2026-07-01T06:00:00Z' })).toBe(3500);
    expect(authoritativeEntryFeeCents({ ...base, nowIso: '2026-07-02T06:00:00Z' })).toBe(3500);
  });

  it('falls back to pre-entry on show day when no day-of fee is set', () => {
    expect(
      authoritativeEntryFeeCents({
        ...base,
        showDayOfShowFee: null,
        nowIso: '2026-07-01T06:00:00Z',
      })
    ).toBe(3000);
  });

  it('falls back to the class fee when the show has no fees', () => {
    expect(
      authoritativeEntryFeeCents({
        ...base,
        showPreEntryFee: null,
        showDayOfShowFee: null,
        classEntryFee: 28,
      })
    ).toBe(2800);
  });

  // MYK9-1931: a class's own fee wins; on the day it carries the show's surcharge.
  it("charges a class's own fee over the show's pre-entry fee", () => {
    expect(authoritativeEntryFeeCents({ ...base, classEntryFee: 40 })).toBe(4000);
    expect(authoritativeEntryFeeCents({ ...base, classEntryFee: 20 })).toBe(2000);
  });

  it("adds the show's day-of surcharge to a class's own fee once the show has started", () => {
    const showDay = { ...base, classEntryFee: 40, nowIso: '2026-07-01T16:00:00Z' };
    expect(authoritativeEntryFeeCents(showDay)).toBe(4500);
    expect(authoritativeEntryFeeCents({ ...showDay, showDayOfShowFee: 25 })).toBe(4000);
    expect(authoritativeEntryFeeCents({ ...showDay, showDayOfShowFee: null })).toBe(4000);
  });

  it("treats a class fee of 0 as no fee of its own: the show's fee", () => {
    expect(authoritativeEntryFeeCents({ ...base, classEntryFee: 0 })).toBe(3000);
    expect(authoritativeEntryFeeCents({ ...base, classEntryFee: '0.00' })).toBe(3000);
  });

  it('respects an explicit $0 class fee (free classes exist)', () => {
    expect(
      authoritativeEntryFeeCents({
        ...base,
        showPreEntryFee: null,
        showDayOfShowFee: null,
        classEntryFee: 0,
      })
    ).toBe(0);
  });

  // MYK9-1931: the server prices this at COALESCE(..., 0) = $0; checkout no longer invents $25.
  it('charges $0 when neither the show nor the class has a fee', () => {
    expect(
      authoritativeEntryFeeCents({
        ...base,
        showPreEntryFee: null,
        showDayOfShowFee: null,
        classEntryFee: null,
      })
    ).toBe(0);
  });

  it('parses numeric strings and currency formatting from DECIMAL columns', () => {
    expect(authoritativeEntryFeeCents({ ...base, showPreEntryFee: '30.50' })).toBe(3050);
    expect(
      authoritativeEntryFeeCents({
        ...base,
        showPreEntryFee: null,
        showDayOfShowFee: null,
        classEntryFee: '$28.00',
      })
    ).toBe(2800);
  });

  it('ignores negative or garbage fees instead of charging them', () => {
    expect(authoritativeEntryFeeCents({ ...base, showPreEntryFee: -5, classEntryFee: 28 })).toBe(
      2800
    );
    expect(
      authoritativeEntryFeeCents({
        ...base,
        showPreEntryFee: 'abc',
        showDayOfShowFee: null,
        classEntryFee: null,
      })
    ).toBe(0);
  });

  it('quotes the pre-entry fee on show day for a pre-entry-only show, whose day-of fee is null (MYK9-2644)', () => {
    expect(
      authoritativeEntryFeeCents({
        ...base,
        showDayOfShowFee: null,
        nowIso: '2026-07-01T12:00:00Z',
      })
    ).toBe(3000);
  });
});
