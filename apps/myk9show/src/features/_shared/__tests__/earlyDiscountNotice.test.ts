import { describe, it, expect } from 'vitest';
import { earlyDiscountNotice } from '../earlyDiscountNotice';

const ZONE = 'America/Chicago';
// Noon on 2027-03-03 in Chicago: the discount's last day.
const ON_LAST_DAY = new Date('2027-03-03T18:00:00Z');
const NEXT_DAY = new Date('2027-03-04T18:00:00Z');
const show = {
  earlyDiscountEndsOn: '2027-03-03',
  preEntryFee: '25',
  dayOfShowFee: '30',
  startDate: '2027-03-12',
};

describe('earlyDiscountNotice (MYK9-3101)', () => {
  it('states the date and the difference through the last day', () => {
    expect(earlyDiscountNotice(show, ZONE, ON_LAST_DAY)).toBe(
      'Early-entry price through Wednesday, March 3, 2027. After that the regular entry fee is $5 higher.'
    );
  });

  it('says the discount ended from the next day', () => {
    expect(earlyDiscountNotice(show, ZONE, NEXT_DAY)).toBe(
      'The early-entry discount ended Wednesday, March 3, 2027.'
    );
  });

  it('formats a fractional difference with cents', () => {
    expect(
      earlyDiscountNotice(
        { ...show, preEntryFee: '$25.00', dayOfShowFee: '$27.50' },
        ZONE,
        ON_LAST_DAY
      )
    ).toContain('$2.50 higher');
  });

  it.each([
    ['no discount date', { ...show, earlyDiscountEndsOn: null }],
    ['day-of fee equal', { ...show, dayOfShowFee: '25' }],
    ['day-of fee below', { ...show, dayOfShowFee: '20' }],
    ['no day-of fee', { ...show, dayOfShowFee: undefined }],
    ['no day-of tier (0)', { ...show, dayOfShowFee: '0' }],
    ['date on the first trial day', { ...show, earlyDiscountEndsOn: '2027-03-12' }],
    ['date after the first trial day', { ...show, earlyDiscountEndsOn: '2027-03-20' }],
  ])('shows nothing: %s', (_name, input) => {
    expect(earlyDiscountNotice(input, ZONE, ON_LAST_DAY)).toBeNull();
  });

  it('shows nothing without a show', () => {
    expect(earlyDiscountNotice(undefined, ZONE, ON_LAST_DAY)).toBeNull();
  });
});
