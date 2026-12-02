import { describe, expect, it } from 'vitest';
import { getEntryCloseAvailability } from './entryCloseGuard';

// 5:00 PM CST Dec 19 2026 is 23:00Z; the window opens 8:00 AM CST Dec 5 (14:00Z).
const base = {
  showId: 'show-1',
  entryOpenDate: '2026-12-05T00:00:00+00:00',
  entryOpenTime: '08:00',
  entryCloseDate: '2026-12-19T00:00:00+00:00',
  entryCloseTime: '17:00',
  entryWindowTimezone: 'America/Chicago',
  isLateEntryMode: false,
  workflowMode: 'exhibitor' as const,
};

describe('getEntryCloseAvailability with stored window times', () => {
  it('is open at 4:59 PM and closed at 5:01 PM on a 5:00 PM close', () => {
    expect(
      getEntryCloseAvailability({ ...base, now: Date.parse('2026-12-19T22:59:00Z') })
    ).toMatchObject({
      canEnter: true,
      unavailableReason: null,
    });
    expect(
      getEntryCloseAvailability({ ...base, now: Date.parse('2026-12-19T23:01:00Z') })
    ).toMatchObject({
      canEnter: false,
      unavailableReason: 'closed',
    });
  });

  it('is not yet open one minute before an 8:00 AM opening and open at it', () => {
    expect(
      getEntryCloseAvailability({ ...base, now: Date.parse('2026-12-05T13:59:00Z') })
    ).toMatchObject({
      canEnter: false,
      unavailableReason: 'not_yet_open',
    });
    expect(
      getEntryCloseAvailability({ ...base, now: Date.parse('2026-12-05T14:00:00Z') }).canEnter
    ).toBe(true);
  });

  it('without stored times, keeps the whole-day rule', () => {
    const days = {
      ...base,
      entryOpenTime: undefined,
      entryCloseTime: undefined,
    };
    expect(
      getEntryCloseAvailability({ ...days, now: Date.parse('2026-12-20T05:30:00Z') }).canEnter
    ).toBe(true);
    expect(
      getEntryCloseAvailability({ ...days, now: Date.parse('2026-12-20T06:00:00Z') }).canEnter
    ).toBe(false);
  });

  it('never blocks an organizer workflow', () => {
    expect(
      getEntryCloseAvailability({
        ...base,
        workflowMode: 'secretary_new',
        now: Date.parse('2026-12-19T23:01:00Z'),
      }).canEnter
    ).toBe(true);
  });
});

describe('the test-only today override', () => {
  it('an override that is not a calendar date means no block', () => {
    expect(
      getEntryCloseAvailability({
        ...base,
        today: 'not-a-date',
        now: Date.parse('2027-06-01T00:00:00Z'),
      })
    ).toMatchObject({ canEnter: true, unavailableReason: null });
  });
});
