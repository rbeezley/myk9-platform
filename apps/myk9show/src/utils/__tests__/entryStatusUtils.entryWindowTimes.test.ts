/**
 * MYK9-2686: `getEntryStatus` judges open and closed by instant (the day plus the stored clock
 * time in the show's zone), the same moments the server enforces.
 */
import { describe, expect, it } from 'vitest';
import type { Show } from '@/types/show-types';
import { getEntryStatus } from '../entryStatusUtils';

function show(overrides: Partial<Show> = {}): Show {
  return {
    id: 'show-1',
    name: 'Window Classic',
    onlineEntriesEnabled: true,
    entryOpenDate: '2026-12-05T00:00:00+00:00',
    entryCloseDate: '2026-12-19T00:00:00+00:00',
    entryOpenTime: '08:00:00',
    entryCloseTime: '17:00:00',
    entryWindowTimeZone: 'America/Chicago',
    ...overrides,
  } as unknown as Show;
}

// December in America/Chicago is standard time, UTC-6.
const at = (iso: string) => ({ now: new Date(iso) });

describe('getEntryStatus by instant', () => {
  it('is not yet open at 7:59 AM and open at 8:00 AM on the opening day', () => {
    const before = getEntryStatus(show(), false, at('2026-12-05T13:59:00Z'));
    expect(before.status).toBe('not_yet_open');
    expect(before.canEnter).toBe(false);
    expect(before.label).toBe('Entries open Dec 5, 2026 at 8:00 AM');
    expect(before.description).toBe('Entries open today');

    const after = getEntryStatus(show(), false, at('2026-12-05T14:00:00Z'));
    expect(after.status).toBe('accepting');
    expect(after.canEnter).toBe(true);
  });

  it('is still open at 5:00 PM and closed from 5:01 PM on a 5:00 PM close', () => {
    const open = getEntryStatus(show(), false, at('2026-12-19T23:00:59Z'));
    expect(open.status).toBe('closing_soon');
    expect(open.label).toBe('Closes Today!');
    expect(open.description).toContain('at 5:00 PM');

    const closed = getEntryStatus(show(), false, at('2026-12-19T23:01:00Z'));
    expect(closed.status).toBe('closed');
    expect(closed.canEnter).toBe(false);
    expect(closed.description).toContain('at 5:00 PM');
  });

  it('treats a show without times as the whole-day window, with no time in its labels', () => {
    const legacy = show({ entryOpenTime: undefined, entryCloseTime: undefined });
    expect(getEntryStatus(legacy, false, at('2026-12-05T05:59:00Z')).status).toBe('not_yet_open');
    expect(getEntryStatus(legacy, false, at('2026-12-05T06:00:00Z')).status).toBe('accepting');
    expect(getEntryStatus(legacy, false, at('2026-12-20T05:59:00Z')).status).toBe('closing_soon');
    const closed = getEntryStatus(legacy, false, at('2026-12-20T06:00:00Z'));
    expect(closed.status).toBe('closed');
    expect(closed.description).not.toContain(' at ');
    expect(getEntryStatus(legacy, false, at('2026-12-01T18:00:00Z')).label).toBe(
      'Entries open Dec 5, 2026'
    );
  });

  it('keeps a 00:00 / 23:59 show on the whole-day boundaries', () => {
    const defaults = show({ entryOpenTime: '00:00:00', entryCloseTime: '23:59:00' });
    expect(getEntryStatus(defaults, false, at('2026-12-05T05:59:59Z')).status).toBe('not_yet_open');
    expect(getEntryStatus(defaults, false, at('2026-12-05T06:00:00Z')).status).toBe('accepting');
    expect(getEntryStatus(defaults, false, at('2026-12-20T05:59:59Z')).status).toBe('closing_soon');
    expect(getEntryStatus(defaults, false, at('2026-12-20T06:00:00Z')).status).toBe('closed');
  });
});
