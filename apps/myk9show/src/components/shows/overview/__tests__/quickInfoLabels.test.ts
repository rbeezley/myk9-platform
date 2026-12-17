import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveEntryWindow } from '@/features/_shared/entryWindowMoment';
import { entryCloseLabel, entryFeeToday, listedEntryFee } from '../quickInfoLabels';

const ZONE = 'America/Chicago';
// Noon Central on 2026-12-17.
const NOON_DEC_17 = new Date('2026-12-17T18:00:00Z');

const windowClosing = (closeDay: string, closeTime?: string) =>
  resolveEntryWindow(
    { entryOpenDate: '2026-11-01', entryCloseDate: closeDay, entryCloseTime: closeTime },
    ZONE
  );

describe('entryCloseLabel (MYK9-3179 C5)', () => {
  it('says today, with the clock time and the show zone, on the closing day', () => {
    expect(entryCloseLabel(windowClosing('2026-12-17'), NOON_DEC_17)).toEqual({
      label: 'Entries Close',
      value: 'Today at 11:59 PM CST',
      sentence: 'Closes today at 11:59 PM CST',
    });
  });

  it('says tomorrow the day before, with a typed close time', () => {
    expect(entryCloseLabel(windowClosing('2026-12-18', '17:00'), NOON_DEC_17)?.value).toBe(
      'Tomorrow at 5:00 PM CST'
    );
  });

  it('names the day further out', () => {
    expect(entryCloseLabel(windowClosing('2026-12-24'), NOON_DEC_17)?.value).toBe(
      'Dec 24 at 11:59 PM CST'
    );
  });

  it('says closed, with the day, once the closing moment has passed', () => {
    expect(entryCloseLabel(windowClosing('2026-12-16'), NOON_DEC_17)).toEqual({
      label: 'Entries Closed',
      value: 'Dec 16 at 11:59 PM CST',
      sentence: 'Closed Dec 16 at 11:59 PM CST',
    });
  });

  it('is null with no close day', () => {
    expect(entryCloseLabel(resolveEntryWindow({}, ZONE), NOON_DEC_17)).toBeNull();
  });
});

describe('entryFeeToday (MYK9-3179 C7)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const show = {
    preEntryFee: '30',
    dayOfShowFee: '35',
    startDate: '2026-12-19T00:00:00Z',
    entryCloseDate: '2026-12-19T00:00:00Z',
  };

  it('is the pre-entry price before show day, naming the day-of price', () => {
    vi.useFakeTimers({ now: NOON_DEC_17 });
    expect(entryFeeToday(show, ZONE)).toEqual({
      todayFee: 30,
      preEntryFee: 30,
      dayOfShowFee: 35,
      tier: 'pre_entry',
    });
  });

  it('is the day-of price from the first trial day, the price the wizard charges', () => {
    vi.useFakeTimers({ now: NOON_DEC_17 });
    expect(entryFeeToday({ ...show, startDate: '2026-12-17T00:00:00Z' }, ZONE)).toMatchObject({
      todayFee: 35,
      tier: 'day_of_show',
    });
  });

  it('is the regular price once the early-entry discount has ended', () => {
    vi.useFakeTimers({ now: NOON_DEC_17 });
    expect(entryFeeToday({ ...show, earlyDiscountEndsOn: '2026-12-10' }, ZONE)).toMatchObject({
      todayFee: 35,
      tier: 'early_discount_over',
    });
  });

  it('has no second price when the day-of fee is unset or equal', () => {
    vi.useFakeTimers({ now: NOON_DEC_17 });
    expect(entryFeeToday({ ...show, dayOfShowFee: '0.00' }, ZONE)?.dayOfShowFee).toBeNull();
    expect(entryFeeToday({ ...show, dayOfShowFee: '30' }, ZONE)?.dayOfShowFee).toBeNull();
  });

  it('reads a fee stored as a number', () => {
    vi.useFakeTimers({ now: NOON_DEC_17 });
    expect(
      entryFeeToday({ ...show, preEntryFee: 0 as unknown as string, dayOfShowFee: '' }, ZONE)
    ).toMatchObject({ todayFee: 0, tier: 'pre_entry' });
  });

  it('is null with no pre-entry fee', () => {
    expect(entryFeeToday({ ...show, preEntryFee: '' }, ZONE)).toBeNull();
  });
});

describe('listedEntryFee (MYK9-3179 C7)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("prints today's price on show day while entries are open", () => {
    vi.useFakeTimers({ now: NOON_DEC_17 });
    const show = {
      preEntryFee: '30',
      dayOfShowFee: '35',
      startDate: '2026-12-17T00:00:00Z',
      entryCloseDate: '2026-12-17T00:00:00Z',
    };
    expect(listedEntryFee(show, windowClosing('2026-12-17'), NOON_DEC_17)).toBe(35);
  });

  it('keeps the pre-entry fee once entries have closed', () => {
    vi.useFakeTimers({ now: NOON_DEC_17 });
    const show = {
      preEntryFee: '30',
      dayOfShowFee: '35',
      startDate: '2026-12-17T00:00:00Z',
      entryCloseDate: '2026-12-16T00:00:00Z',
    };
    expect(listedEntryFee(show, windowClosing('2026-12-16'), NOON_DEC_17)).toBe(30);
  });
});
