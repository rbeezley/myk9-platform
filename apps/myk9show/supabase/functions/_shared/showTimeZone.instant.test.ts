// @vitest-environment node
/**
 * MYK9-2676: `instantInTimeZone` resolves a show's wall-clock moment exactly as
 * Postgres resolves `timestamp AT TIME ZONE` in `private.show_entry_window`
 * (MYK9-2675). The instants below are the ones plan section 8 and
 * `supabase/tests/entry_window_times_test.sql` pin, so a mismatch fails here first.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { instantInTimeZone } from './showTimeZone';

const originalTz = process.env.TZ;
beforeEach(() => {
  // A process zone that is neither show zone, so nothing leans on the host clock.
  process.env.TZ = 'Asia/Tokyo';
});
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

const iso = (day: string, time: string, tz: string) =>
  instantInTimeZone(day, time, tz).toISOString();

describe('instantInTimeZone', () => {
  it('an 8:00 AM opening in America/Chicago (CST) is 14:00 UTC', () => {
    expect(iso('2026-12-05', '08:00', 'America/Chicago')).toBe('2026-12-05T14:00:00.000Z');
  });

  it('accepts the Postgres time text with seconds', () => {
    expect(iso('2026-12-05', '08:00:00', 'America/Chicago')).toBe('2026-12-05T14:00:00.000Z');
  });

  it('a Los Angeles evening lands on the next UTC day', () => {
    // 17:00 PST = 01:00 UTC the next day; 23:59 PDT = 06:59 UTC the next day.
    expect(iso('2026-12-05', '17:00', 'America/Los_Angeles')).toBe('2026-12-06T01:00:00.000Z');
    expect(iso('2027-06-10', '23:59', 'America/Los_Angeles')).toBe('2027-06-11T06:59:00.000Z');
  });

  it('a repeated fall-back time takes the later (standard) offset', () => {
    // 2027-11-07 America/Chicago: 1:30 AM happens twice; the second (CST) is 07:30 UTC.
    expect(iso('2027-11-07', '01:30', 'America/Chicago')).toBe('2027-11-07T07:30:00.000Z');
    // Either side of the repeated hour resolves unambiguously.
    expect(iso('2027-11-07', '00:30', 'America/Chicago')).toBe('2027-11-07T05:30:00.000Z');
    expect(iso('2027-11-07', '02:30', 'America/Chicago')).toBe('2027-11-07T08:30:00.000Z');
  });

  it('a nonexistent spring-forward time takes the offset before the change', () => {
    // 2027-03-14 America/Chicago: 2:30 AM does not exist; Postgres gives 08:30 UTC.
    expect(iso('2027-03-14', '02:30', 'America/Chicago')).toBe('2027-03-14T08:30:00.000Z');
    expect(iso('2027-03-14', '01:30', 'America/Chicago')).toBe('2027-03-14T07:30:00.000Z');
    expect(iso('2027-03-14', '03:30', 'America/Chicago')).toBe('2027-03-14T08:30:00.000Z');
  });

  it('the default times 00:00 and 23:59 are local midnight and the last minute', () => {
    expect(iso('2026-12-05', '00:00', 'America/New_York')).toBe('2026-12-05T05:00:00.000Z');
    expect(iso('2026-12-05', '23:59', 'America/New_York')).toBe('2026-12-06T04:59:00.000Z');
  });

  it('works in UTC itself', () => {
    expect(iso('2026-12-05', '17:00', 'UTC')).toBe('2026-12-05T17:00:00.000Z');
  });

  it('throws on a malformed day or time', () => {
    expect(() => instantInTimeZone('2026-12-5', '08:00', 'UTC')).toThrow(/bad day or time/);
    expect(() => instantInTimeZone('2026-12-05', '8am', 'UTC')).toThrow(/bad day or time/);
  });
});
