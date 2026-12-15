// @vitest-environment node
/**
 * MYK9-3098: checkout's price (`authoritativeEntryFeeCents`, which stripe-checkout, the
 * webhook and payment links charge) runs the early-discount matrix CI runs through
 * `private.price_entry_fee` (supabase/tests/myk9_3098_early_discount_price_test.sql) and the
 * client runs through `getShowEntryFee`. Every row: one rule in all three runners.
 */
import { describe, expect, it } from 'vitest';
import { authoritativeEntryFeeCents } from './authoritativeFee';
import {
  addCalendarDays,
  readEarlyDiscountSharedCases,
  type EarlyDiscountCase,
} from '@/test/utils/earlyDiscountSharedCases';

// Noon on 2027-02-10 in Chicago, the shows' zone.
const NOW_ISO = '2027-02-10T18:00:00Z';
const TODAY = '2027-02-10';

const cents = (row: EarlyDiscountCase, nowIso = NOW_ISO, zone = 'America/Chicago') =>
  authoritativeEntryFeeCents({
    showPreEntryFee: row.pre,
    showDayOfShowFee: row.dos,
    // Checkout reads "day-of" as the show having started.
    showStartDate: row.dayOf ? TODAY : '2027-03-12',
    showEarlyDiscountEndsOn: row.endsIn === null ? null : addCalendarDays(TODAY, row.endsIn),
    classEntryFee: row.classFee,
    showOrganization: 'AKC',
    showTimeZone: zone,
    nowIso,
  });

const cases = readEarlyDiscountSharedCases();

describe('authoritativeEntryFeeCents agrees with private.price_entry_fee (MYK9-3098)', () => {
  it('reads the whole matrix', () => {
    expect(cases.length).toBeGreaterThanOrEqual(13);
  });

  it.each(cases.map(row => [row.label, row] as const))('%s', (_label, row) => {
    expect(cents(row)).toBe(Math.round(row.expected * 100));
  });

  it("reads today in the show's zone", () => {
    const lastDay = cases.find(row => row.label === 'discount ends today is still the early price');
    expect(lastDay).toBeDefined();
    // 01:00 UTC on the 11th is still the 10th in Chicago, already the 11th in Tokyo.
    expect(cents(lastDay!, '2027-02-11T01:00:00Z')).toBe(2500);
    expect(cents(lastDay!, '2027-02-11T01:00:00Z', 'Asia/Tokyo')).toBe(3000);
  });
});
