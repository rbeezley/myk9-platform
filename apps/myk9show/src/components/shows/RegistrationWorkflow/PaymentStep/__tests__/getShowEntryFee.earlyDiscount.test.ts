/**
 * MYK9-3098: the client quote follows the early-discount date the way the server does. The
 * rows live once, in supabase/tests/myk9_3098_early_discount_price_test.sql, where CI runs
 * them through `private.price_entry_fee`; checkout runs them in
 * authoritativeFee.earlyDiscount.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getShowEntryFee, type ShowFeeInfo } from '../utils';
import { isDayOfShowEntry } from '@/features/_shared/isDayOfShowEntry';
import {
  addCalendarDays,
  readEarlyDiscountSharedCases,
  type EarlyDiscountCase,
} from '@/test/utils/earlyDiscountSharedCases';

// Noon on 2027-02-10 in Chicago, the shows' zone.
const NOW = new Date('2027-02-10T18:00:00Z');
const TODAY = '2027-02-10';

function showFor(row: EarlyDiscountCase): ShowFeeInfo {
  return {
    preEntryFee: row.pre === null ? '' : String(row.pre),
    dayOfShowFee: row.dos === null ? undefined : String(row.dos),
    startDate: '2027-03-12',
    entryCloseDate: '2027-03-12',
    entryWindowTimezone: 'America/Chicago',
    earlyDiscountEndsOn: row.endsIn === null ? null : addCalendarDays(TODAY, row.endsIn),
  };
}

const cases = readEarlyDiscountSharedCases();

describe('getShowEntryFee agrees with private.price_entry_fee (MYK9-3098 shared cases)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads the whole matrix', () => {
    expect(cases.length).toBeGreaterThanOrEqual(13);
  });

  it.each(cases.map(row => [row.label, row] as const))('%s', (_label, row) => {
    expect(getShowEntryFee(showFor(row), row.classFee ?? undefined, row.dayOf)).toBe(row.expected);
  });

  it('decides the day without being told whether it is a day-of entry', () => {
    const ended = cases.find(
      row => row.label === 'discount ended yesterday charges the day-of price'
    );
    expect(ended).toBeDefined();
    expect(getShowEntryFee(showFor(ended!))).toBe(30);
  });

  it('moves only the price: the entry is still a pre-entry for the registry', () => {
    const ended = cases.find(
      row => row.label === 'discount ended yesterday charges the day-of price'
    );
    const show = showFor(ended!);
    expect(
      isDayOfShowEntry({
        startDate: show.startDate,
        entryCloseDate: show.entryCloseDate,
        timeZone: show.entryWindowTimezone,
      })
    ).toBe(false);
  });

  it('reads today in the show zone, not the device zone', () => {
    // 2027-02-11 01:00 UTC is still 2027-02-10 in Chicago: the last discount day there.
    vi.setSystemTime(new Date('2027-02-11T01:00:00Z'));
    const show: ShowFeeInfo = {
      preEntryFee: '25',
      dayOfShowFee: '30',
      startDate: '2027-03-12',
      entryCloseDate: '2027-03-12',
      entryWindowTimezone: 'America/Chicago',
      earlyDiscountEndsOn: TODAY,
    };
    expect(getShowEntryFee(show)).toBe(25);
    expect(getShowEntryFee({ ...show, entryWindowTimezone: 'Asia/Tokyo' })).toBe(30);
  });
});
