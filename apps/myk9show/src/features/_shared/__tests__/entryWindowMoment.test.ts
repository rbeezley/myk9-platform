import { describe, expect, it } from 'vitest';
import {
  formatEntryTime,
  formatEntryWindowLabel,
  getEntryWindowMoments,
  instantInTimeZone,
  isEntryWindowOpen,
  withEntryTime,
} from '../entryWindowMoment';

describe('instantInTimeZone', () => {
  it('resolves a repeated fall-back time to the later, standard offset', () => {
    // 1:30 AM on 2027-11-07 in America/Chicago happens twice; the second is 07:30 UTC.
    expect(instantInTimeZone('2027-11-07', '01:30', 'America/Chicago').toISOString()).toBe(
      '2027-11-07T07:30:00.000Z'
    );
  });

  it('resolves a nonexistent spring-forward time to the offset before the change', () => {
    // 2:30 AM on 2027-03-14 in America/Chicago does not exist; Postgres gives 08:30 UTC.
    expect(instantInTimeZone('2027-03-14', '02:30', 'America/Chicago').toISOString()).toBe(
      '2027-03-14T08:30:00.000Z'
    );
  });

  it('resolves an ordinary time in daylight and standard time', () => {
    expect(instantInTimeZone('2026-07-01', '08:00', 'America/Chicago').toISOString()).toBe(
      '2026-07-01T13:00:00.000Z'
    );
    expect(instantInTimeZone('2026-12-05', '08:00:00', 'America/Chicago').toISOString()).toBe(
      '2026-12-05T14:00:00.000Z'
    );
  });
});

describe('getEntryWindowMoments', () => {
  const stored = {
    entryOpenDate: '2026-12-05T00:00:00+00:00',
    entryOpenTime: '08:00:00',
    entryCloseDate: '2026-12-19T00:00:00+00:00',
    entryCloseTime: '17:00:00',
  };

  it('opens at the open time and closes one minute after the close time', () => {
    const { opensAt, closesAt } = getEntryWindowMoments(stored, 'America/Chicago');
    expect(opensAt?.toISOString()).toBe('2026-12-05T14:00:00.000Z');
    expect(closesAt?.toISOString()).toBe('2026-12-19T23:01:00.000Z');
  });

  it('keeps the show-local day for a Los Angeles evening that falls past UTC midnight', () => {
    // 5:00 PM PST on Dec 19 is 01:00 UTC on Dec 20; the day stays the 19th.
    const { closesAt } = getEntryWindowMoments(
      { ...stored, entryCloseDate: '2026-12-19', entryCloseTime: '17:00' },
      'America/Los_Angeles'
    );
    expect(closesAt?.toISOString()).toBe('2026-12-20T01:01:00.000Z');
  });

  it('falls back to the whole-day defaults when no times are stored', () => {
    const { opensAt, closesAt } = getEntryWindowMoments(
      { entryOpenDate: '2026-12-05', entryCloseDate: '2026-12-19' },
      'America/New_York'
    );
    expect(opensAt?.toISOString()).toBe('2026-12-05T05:00:00.000Z');
    // 23:59 plus one minute is the next local midnight.
    expect(closesAt?.toISOString()).toBe('2026-12-20T05:00:00.000Z');
  });

  it('returns null for a missing day', () => {
    expect(getEntryWindowMoments({}, 'America/Chicago')).toEqual({
      opensAt: null,
      closesAt: null,
    });
  });
});

describe('isEntryWindowOpen', () => {
  const moments = getEntryWindowMoments(
    {
      entryOpenDate: '2026-12-05',
      entryOpenTime: '08:00',
      entryCloseDate: '2026-12-19',
      entryCloseTime: '17:00',
    },
    'America/Chicago'
  );

  it.each([
    ['2026-12-05T13:59:00Z', false], // 7:59 AM
    ['2026-12-05T14:00:00Z', true], // 8:00 AM
    ['2026-12-19T22:59:00Z', true], // 4:59 PM
    ['2026-12-19T23:00:59Z', true], // 5:00:59 PM
    ['2026-12-19T23:01:00Z', false], // 5:01 PM
  ])('at %s open is %s', (iso, open) => {
    expect(isEntryWindowOpen(moments, new Date(iso))).toBe(open);
  });
});

describe('labels', () => {
  it('prints 12 hour times', () => {
    expect(formatEntryTime('08:00:00')).toBe('8:00 AM');
    expect(formatEntryTime('00:00:00')).toBe('12:00 AM');
    expect(formatEntryTime('12:05')).toBe('12:05 PM');
    expect(formatEntryTime('23:59:00')).toBe('11:59 PM');
    expect(formatEntryTime(undefined)).toBeNull();
  });

  it('prints the day and the time, or the day alone without a time', () => {
    expect(formatEntryWindowLabel('2026-12-05T00:00:00+00:00', '08:00:00')).toBe(
      'Dec 5 at 8:00 AM'
    );
    expect(formatEntryWindowLabel('2026-12-05', undefined)).toBe('Dec 5');
    expect(formatEntryWindowLabel(null, '08:00')).toBeNull();
    expect(withEntryTime('December 5', '8:00 AM')).toBe('December 5 at 8:00 AM');
    expect(withEntryTime('December 5', null)).toBe('December 5');
  });
});
