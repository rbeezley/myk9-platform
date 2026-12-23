import { describe, expect, it } from 'vitest';
import { coverDateBlock } from '../coverFacts';

describe('coverDateBlock', () => {
  it.each([
    ['2027-02-05', '2027-02-06', '5 & 6'],
    ['2027-03-19', '2027-03-21', '19–21'],
    ['2027-03-19', '2027-03-19', '19'],
    ['2027-03-19T00:00:00+00:00', null, '19'],
  ])('reads %s to %s as the stored days', (start, end, days) => {
    expect(coverDateBlock(start, end)?.days).toBe(days);
  });

  it('leaves a show across months, or with no date, to the full date range', () => {
    expect(coverDateBlock('2027-01-31', '2027-02-01')).toBeNull();
    expect(coverDateBlock('', '')).toBeNull();
  });
});
