/**
 * MYK9-2686: `getEntryStatus` judges the window by instant: the stored opening and closing
 * times in the show's zone, with the server's one-minute close (a 5:00 PM close accepts
 * through 17:00:59 and refuses from 17:01:00).
 */
import { describe, expect, it } from 'vitest';
import { getEntryStatus } from '@/utils/entryStatusUtils';
import type { Show } from '@/types/show-types';

function windowShow(overrides: Partial<Show> = {}): Show {
  return {
    id: 'show-times',
    name: 'Timed Window Show',
    entryOpenDate: '2026-12-05T00:00:00+00:00',
    entryOpenTime: '08:00:00',
    entryCloseDate: '2026-12-19T00:00:00+00:00',
    entryCloseTime: '17:00:00',
    onlineEntriesEnabled: true,
    startDate: '2027-01-23',
    endDate: '2027-01-24',
    entryWindowTimeZone: 'America/Chicago',
    ...overrides,
  } as Show;
}

const info = (show: Show, isoUtc: string) =>
  getEntryStatus(show, false, { hasEntryClassInventory: true, now: new Date(isoUtc) });

describe('getEntryStatus at the opening minute', () => {
  it('is not yet open at 7:59 AM and says when it opens, with the time', () => {
    // Dec 5 07:59 CST = 13:59 UTC.
    const status = info(windowShow(), '2026-12-05T13:59:00Z');
    expect(status.status).toBe('not_yet_open');
    expect(status.label).toBe('Entries open Dec 5, 2026 at 8:00 AM');
    expect(status.description).toBe('Entries open today at 8:00 AM');
    expect(status.canEnter).toBe(false);
  });

  it('is open at 8:00 AM', () => {
    const status = info(windowShow(), '2026-12-05T14:00:00Z');
    expect(status.status).toBe('accepting');
    expect(status.canEnter).toBe(true);
  });
});

describe('getEntryStatus at the closing minute', () => {
  it('is still open at 5:00 PM on the close day and says when it closes', () => {
    // Dec 19 17:00 CST = 23:00 UTC.
    const status = info(windowShow(), '2026-12-19T23:00:00Z');
    expect(status.status).toBe('closing_soon');
    expect(status.label).toBe('Closes Today!');
    expect(status.description).toContain('at 5:00 PM');
    expect(status.canEnter).toBe(true);
  });

  it('is closed from 5:01 PM', () => {
    const status = info(windowShow(), '2026-12-19T23:01:00Z');
    expect(status.status).toBe('closed');
    expect(status.label).toBe('Entries Closed');
    expect(status.description).toContain('at 5:00 PM');
    expect(status.canEnter).toBe(false);
  });
});

describe('getEntryStatus for a show on the 00:00 / 23:59 defaults', () => {
  const defaults = windowShow({ entryOpenTime: '00:00:00', entryCloseTime: '23:59:00' });

  it('opens at local midnight and closes at the next local midnight, as the day rule did', () => {
    expect(info(defaults, '2026-12-05T05:59:59Z').status).toBe('not_yet_open');
    expect(info(defaults, '2026-12-05T06:00:00Z').status).toBe('accepting');
    expect(info(defaults, '2026-12-20T05:59:59Z').status).toBe('closing_soon');
    expect(info(defaults, '2026-12-20T06:00:00Z').status).toBe('closed');
  });

  it('a show with no stored times behaves the same', () => {
    const bare = windowShow();
    delete bare.entryOpenTime;
    delete bare.entryCloseTime;
    expect(info(bare, '2026-12-05T06:00:00Z').status).toBe('accepting');
    expect(info(bare, '2026-12-20T06:00:00Z').status).toBe('closed');
  });
});
