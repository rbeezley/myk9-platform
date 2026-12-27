import { afterAll, beforeAll, describe, it, expect } from 'vitest';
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

// MYK9-1260: day arithmetic is calendar-based, so a DST change does not move a bucket.
describe.each(['UTC', 'America/Chicago'])('getUrgency across DST in %s', zone => {
  const originalTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = zone;
  });
  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('runs in the intended timezone (known-answer)', () => {
    expect(new Date(2026, 9, 19).getTimezoneOffset()).toBe(zone === 'UTC' ? 0 : 300);
    expect(new Date(2026, 10, 2).getTimezoneOffset()).toBe(zone === 'UTC' ? 0 : 360);
  });

  it.each([
    ['2026-10-28', '2026-11-04', 'this-week'],
    ['2026-10-28', '2026-11-05', 'future'],
    ['2027-03-10', '2027-03-17', 'this-week'],
    ['2027-03-10', '2027-03-18', 'future'],
    ['2026-11-01', '2026-11-01', 'today'],
    ['2026-11-01', '2026-10-31', 'overdue'],
  ])('from %s, %s is %s', (today, due, expected) => {
    expect(getUrgency(parseDateOnly(due)!, parseDateOnly(today)!)).toBe(expected);
  });
});
