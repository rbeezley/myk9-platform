import { describe, expect, it } from 'vitest';
import { buildDateBlock } from '../utils/dateBlock';

describe('buildDateBlock', () => {
  it.each([
    ['2027-02-05', '2027-02-05', false, 'February', '5', '2027'],
    ['2027-02-05', '2027-02-06', false, 'February', '5 & 6', '2027'],
    ['2027-02-05', '2027-02-07', false, 'February', '5\u20137', '2027'],
    ['2027-01-30', '2027-02-01', true, 'Jan 30', 'Feb 1', '2027'],
    ['2026-12-31', '2027-01-02', true, 'Dec 31', 'Jan 2', '2026\u201327'],
  ])('%s to %s', (start, end, cross, top, middle, bottom) => {
    expect(buildDateBlock(start, end)).toEqual({ cross, top, middle, bottom });
  });

  it('reads a timestamp by its stored day, and needs a start date', () => {
    expect(buildDateBlock('2027-02-05T00:00:00+00:00', null)?.middle).toBe('5');
    expect(buildDateBlock(null, '2027-02-05')).toBeNull();
  });
});
