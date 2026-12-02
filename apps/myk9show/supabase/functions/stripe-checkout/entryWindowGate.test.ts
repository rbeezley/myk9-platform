// @vitest-environment node
/**
 * MYK9-2676: stripe-checkout refuses after the closing MOMENT, not the closing day,
 * with the same answer as private.show_entry_window (MYK9-2675) for every minute.
 */
import { describe, expect, it } from 'vitest';
import {
  ENTRY_CLOSED_ERROR,
  ENTRY_NOT_YET_OPEN_ERROR,
  entryWindowRefusal,
  type ShowEntryWindowFields,
} from './entryWindowGate';

const CHICAGO = 'America/Chicago';

// Stored as PostgREST returns them: dates at midnight UTC, times as Postgres `time` text.
const fivePmClose: ShowEntryWindowFields = {
  entry_open_date: '2026-11-01T00:00:00+00:00',
  entry_open_time: '08:00:00',
  entry_close_date: '2026-12-04T00:00:00+00:00',
  entry_close_time: '17:00:00',
};

const defaultTimes: ShowEntryWindowFields = {
  ...fivePmClose,
  entry_open_time: '00:00:00',
  entry_close_time: '23:59:00',
};

const at = (isoUtc: string) => new Date(isoUtc);

describe('entryWindowRefusal', () => {
  it('a 5:00 PM close accepts at 17:00:30 and refuses at 17:01:00 (CST = UTC-6)', () => {
    expect(entryWindowRefusal(fivePmClose, CHICAGO, at('2026-12-04T23:00:30Z'))).toBeNull();
    expect(entryWindowRefusal(fivePmClose, CHICAGO, at('2026-12-04T23:00:59.999Z'))).toBeNull();
    expect(entryWindowRefusal(fivePmClose, CHICAGO, at('2026-12-04T23:01:00Z'))).toBe(
      ENTRY_CLOSED_ERROR
    );
    // The exhibitor-facing copy itself, so swapping the two messages fails here.
    expect(entryWindowRefusal(fivePmClose, CHICAGO, at('2026-12-04T23:01:00Z'))).toBe(
      'Online entry has closed for this show.'
    );
  });

  it('an 8:00 AM opening refuses at 7:59 and accepts at 8:00 local', () => {
    expect(entryWindowRefusal(fivePmClose, CHICAGO, at('2026-11-01T12:59:00Z'))).toBe(
      ENTRY_NOT_YET_OPEN_ERROR
    );
    expect(entryWindowRefusal(fivePmClose, CHICAGO, at('2026-11-01T12:59:00Z'))).toBe(
      'Online entry has not opened yet for this show.'
    );
    // 2026-11-01 is the fall-back day: 8:00 AM is CST, 14:00 UTC.
    expect(entryWindowRefusal(fivePmClose, CHICAGO, at('2026-11-01T13:59:59Z'))).toBe(
      ENTRY_NOT_YET_OPEN_ERROR
    );
    expect(entryWindowRefusal(fivePmClose, CHICAGO, at('2026-11-01T14:00:00Z'))).toBeNull();
  });

  describe('default times behave exactly as the old calendar-day rule', () => {
    // The old rule: refuse when today-in-zone < open day or > close day.
    const oldRule = (now: Date): string | null => {
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: CHICAGO,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now);
      if (today < '2026-11-01') return ENTRY_NOT_YET_OPEN_ERROR;
      if (today > '2026-12-04') return ENTRY_CLOSED_ERROR;
      return null;
    };

    it.each([
      '2026-11-01T04:59:59Z', // Oct 31 23:59:59 CDT
      '2026-11-01T05:00:00Z', // Nov 1 00:00 CDT: opens
      '2026-11-01T12:00:00Z',
      '2026-12-04T23:01:00Z', // close day afternoon: still open by default
      '2026-12-05T05:59:59Z', // Dec 4 23:59:59 CST: last second
      '2026-12-05T06:00:00Z', // Dec 5 00:00 CST: closed
      '2026-12-06T12:00:00Z',
    ])('at %s', isoUtc => {
      const now = at(isoUtc);
      expect(entryWindowRefusal(defaultTimes, CHICAGO, now)).toBe(oldRule(now));
    });

    it('a NULL time takes the whole-day default', () => {
      const nullTimes = { ...defaultTimes, entry_open_time: null, entry_close_time: null };
      expect(entryWindowRefusal(nullTimes, CHICAGO, at('2026-12-05T05:59:59Z'))).toBeNull();
      expect(entryWindowRefusal(nullTimes, CHICAGO, at('2026-12-05T06:00:00Z'))).toBe(
        ENTRY_CLOSED_ERROR
      );
    });
  });

  it('a missing date leaves that side of the window open', () => {
    const noDates = { ...fivePmClose, entry_open_date: null, entry_close_date: null };
    expect(entryWindowRefusal(noDates, CHICAGO, at('2020-01-01T00:00:00Z'))).toBeNull();
    expect(entryWindowRefusal(noDates, CHICAGO, at('2030-01-01T00:00:00Z'))).toBeNull();
  });

  it('a Los Angeles 5:00 PM close is checked across UTC midnight', () => {
    const la = { ...fivePmClose, entry_close_date: '2026-12-04T00:00:00+00:00' };
    // 17:00:30 PST on Dec 4 is 01:00:30 UTC on Dec 5.
    expect(entryWindowRefusal(la, 'America/Los_Angeles', at('2026-12-05T01:00:30Z'))).toBeNull();
    expect(entryWindowRefusal(la, 'America/Los_Angeles', at('2026-12-05T01:01:00Z'))).toBe(
      ENTRY_CLOSED_ERROR
    );
  });

  it('DST closes resolve as the server does', () => {
    const fallBack = {
      ...fivePmClose,
      entry_close_date: '2027-11-07T00:00:00+00:00',
      entry_close_time: '01:30:00',
    };
    // Open at the first 1:45 AM (06:45 UTC), refused at 07:31 UTC after the second 1:30.
    expect(entryWindowRefusal(fallBack, CHICAGO, at('2027-11-07T06:45:00Z'))).toBeNull();
    expect(entryWindowRefusal(fallBack, CHICAGO, at('2027-11-07T07:31:00Z'))).toBe(
      ENTRY_CLOSED_ERROR
    );

    const springForward = {
      ...fivePmClose,
      entry_close_date: '2027-03-14T00:00:00+00:00',
      entry_close_time: '02:30:00',
    };
    // 2:30 AM resolves to 08:30 UTC; the minute is added, so 08:30:30 still accepts.
    expect(entryWindowRefusal(springForward, CHICAGO, at('2027-03-14T08:29:00Z'))).toBeNull();
    expect(entryWindowRefusal(springForward, CHICAGO, at('2027-03-14T08:31:00Z'))).toBe(
      ENTRY_CLOSED_ERROR
    );
  });
});
