/**
 * MYK9-2686: the client's one source of entry-window instants and labels. It must answer as
 * `private.show_entry_window` (MYK9-2675) and the Deno copy (MYK9-2676) do, for every minute and
 * both DST transitions: the same instants the SQL and Deno tests assert.
 */
import { describe, expect, it } from 'vitest';
import {
  entryWindowPhase,
  formatEntryMoment,
  instantInTimeZone,
  isEntryWindowOpen,
  normalizeEntryTime,
  resolveEntryWindow,
} from '../entryWindowMoment';

const CHICAGO = 'America/Chicago';
const LOS_ANGELES = 'America/Los_Angeles';

describe('instantInTimeZone', () => {
  it('resolves an ordinary wall time', () => {
    expect(instantInTimeZone('2026-12-04', '17:00', CHICAGO).toISOString()).toBe(
      '2026-12-04T23:00:00.000Z'
    );
  });

  it('takes the later (standard) offset for a repeated fall-back time', () => {
    // 1:30 AM on 2027-11-07 happens twice in Chicago; Postgres takes the second, 07:30 UTC.
    expect(instantInTimeZone('2027-11-07', '01:30', CHICAGO).toISOString()).toBe(
      '2027-11-07T07:30:00.000Z'
    );
  });

  it('takes the offset before the change for a nonexistent spring-forward time', () => {
    // 2:30 AM on 2027-03-14 does not exist in Chicago; Postgres resolves it to 08:30 UTC.
    expect(instantInTimeZone('2027-03-14', '02:30', CHICAGO).toISOString()).toBe(
      '2027-03-14T08:30:00.000Z'
    );
  });

  it('accepts HH:MM:SS as Postgres prints a time column', () => {
    expect(instantInTimeZone('2026-12-04', '17:00:00', CHICAGO).toISOString()).toBe(
      '2026-12-04T23:00:00.000Z'
    );
  });

  it('refuses a malformed day or time', () => {
    expect(() => instantInTimeZone('12/04/2026', '17:00', CHICAGO)).toThrow();
    expect(() => instantInTimeZone('2026-12-04', '5pm', CHICAGO)).toThrow();
  });
});

describe('resolveEntryWindow', () => {
  const stored = {
    entryOpenDate: '2026-11-01T00:00:00+00:00',
    entryOpenTime: '08:00:00',
    entryCloseDate: '2026-12-04T00:00:00+00:00',
    entryCloseTime: '17:00:00',
  };

  it('opens at the open time and closes one minute after the close time, in the show zone', () => {
    const window = resolveEntryWindow(stored, CHICAGO);
    // Nov 1 2026 is the fall-back day: 8:00 AM is already CST.
    expect(window.opensAt?.toISOString()).toBe('2026-11-01T14:00:00.000Z');
    expect(window.closesAt?.toISOString()).toBe('2026-12-04T23:01:00.000Z');
    expect(window.openTime).toBe('08:00');
    expect(window.closeTime).toBe('17:00');
  });

  it('reads a day across UTC midnight in Los Angeles as the day it names', () => {
    // A 5:00 PM PST close on Dec 4 is 01:00 UTC on Dec 5; the stored day stays Dec 4.
    const window = resolveEntryWindow(stored, LOS_ANGELES);
    expect(window.closesAt?.toISOString()).toBe('2026-12-05T01:01:00.000Z');
    expect(window.closeDay).toBe('2026-12-04');
  });

  it('a missing time is the whole-day default: opens at midnight, closes at the next midnight', () => {
    const window = resolveEntryWindow(
      { entryOpenDate: '2026-11-01', entryCloseDate: '2026-12-04' },
      CHICAGO
    );
    expect(window.opensAt?.toISOString()).toBe('2026-11-01T05:00:00.000Z');
    expect(window.closesAt?.toISOString()).toBe('2026-12-05T06:00:00.000Z');
  });

  it('has no instant for a side with no day', () => {
    const window = resolveEntryWindow({ entryOpenDate: '', entryCloseDate: null }, CHICAGO);
    expect(window.opensAt).toBeNull();
    expect(window.closesAt).toBeNull();
    expect(isEntryWindowOpen(window, new Date())).toBe(true);
  });
});

describe('entryWindowPhase at the boundary minute', () => {
  const window = resolveEntryWindow(
    {
      entryOpenDate: '2026-11-02',
      entryOpenTime: '08:00',
      entryCloseDate: '2026-12-04',
      entryCloseTime: '17:00',
    },
    CHICAGO
  );
  const at = (iso: string) => new Date(iso);

  it('is not yet open at 7:59 and open at 8:00', () => {
    expect(entryWindowPhase(window, at('2026-11-02T13:59:59Z'))).toBe('not_yet_open');
    expect(entryWindowPhase(window, at('2026-11-02T14:00:00Z'))).toBe('open');
  });

  it('is open at 5:00 PM and 17:00:59, closed from 5:01 PM', () => {
    expect(entryWindowPhase(window, at('2026-12-04T23:00:00Z'))).toBe('open');
    expect(entryWindowPhase(window, at('2026-12-04T23:00:59.999Z'))).toBe('open');
    expect(entryWindowPhase(window, at('2026-12-04T23:01:00Z'))).toBe('closed');
  });

  it('a 1:30 AM close on the fall-back night stays open through the repeated hour', () => {
    const fall = resolveEntryWindow(
      { entryOpenDate: '2027-11-01', entryCloseDate: '2027-11-07', entryCloseTime: '01:30' },
      CHICAGO
    );
    // The first 1:45 AM (06:45 UTC) is open; after the second 1:30 (07:31 UTC) it is closed.
    expect(entryWindowPhase(fall, at('2027-11-07T06:45:00Z'))).toBe('open');
    expect(entryWindowPhase(fall, at('2027-11-07T07:31:00Z'))).toBe('closed');
  });

  it('a 2:30 AM close on the spring-forward day resolves to 08:30 UTC', () => {
    const spring = resolveEntryWindow(
      { entryOpenDate: '2027-03-01', entryCloseDate: '2027-03-14', entryCloseTime: '02:30' },
      CHICAGO
    );
    expect(entryWindowPhase(spring, at('2027-03-14T08:29:00Z'))).toBe('open');
    expect(entryWindowPhase(spring, at('2027-03-14T08:31:00Z'))).toBe('closed');
  });
});

describe('labels', () => {
  it('prints the day and the time as typed, midnight included', () => {
    expect(formatEntryMoment('2026-12-05', '08:00')).toBe('Dec 5 at 8:00 AM');
    expect(formatEntryMoment('2026-12-19', '23:59')).toBe('Dec 19 at 11:59 PM');
    expect(formatEntryMoment('2026-12-05', '00:00')).toBe('Dec 5 at 12:00 AM');
    expect(formatEntryMoment('2026-12-05', '17:00', 'long')).toBe(
      'Saturday, December 5, 2026 at 5:00 PM'
    );
  });

  it('prints nothing for a missing day', () => {
    expect(formatEntryMoment(null, '08:00')).toBe('');
  });

  it('normalizes Postgres time text and falls back for a bad value', () => {
    expect(normalizeEntryTime('17:00:00', '23:59')).toBe('17:00');
    expect(normalizeEntryTime(null, '23:59')).toBe('23:59');
    expect(normalizeEntryTime('25:00', '23:59')).toBe('23:59');
  });
});
