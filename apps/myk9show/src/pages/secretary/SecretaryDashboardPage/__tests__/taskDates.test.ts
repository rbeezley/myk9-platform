import { describe, it, expect } from 'vitest';
import { getUrgency, parseDateOnly } from '../taskDates';

describe('getUrgency', () => {
  const today = new Date(2027, 2, 15);

  it.each([
    [14, 'overdue'],
    [15, 'today'],
    [22, 'this-week'],
    [23, 'future'],
  ])('classifies March %i as %s', (day, expected) => {
    expect(getUrgency(new Date(2027, 2, day), today)).toBe(expected);
  });
});

describe('parseDateOnly', () => {
  it('reads the date as that local calendar day', () => {
    const date = parseDateOnly('2027-03-15');
    expect([date?.getFullYear(), date?.getMonth(), date?.getDate()]).toEqual([2027, 2, 15]);
  });

  it('returns null for anything else', () => {
    expect(parseDateOnly('03/15/2027')).toBeNull();
  });
});
