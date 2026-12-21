import { describe, expect, it } from 'vitest';
import { showFactory } from '@/test/utils/factories';
import type { SyncableTrial } from '@/store/trial-store-types';
import type { Show } from '@/types/show-types';
import { buildEntryCloseItems } from '../entryCloseAttention';

// MYK9-3315: opens Dec 23 08:00, closes Dec 27 17:00 America/Chicago (CST, UTC-6).
const show = (overrides: Partial<Show> = {}) =>
  showFactory.build({
    id: 'show-1',
    name: 'Winter Trials',
    startDate: '2027-01-01',
    status: 'published',
    entryOpenDate: '2026-12-23',
    entryOpenTime: '08:00',
    entryCloseDate: '2026-12-27',
    entryCloseTime: '17:00',
    ...overrides,
  });

const chicagoTrial = [
  { id: 't1', showId: 'show-1', trialDate: '2027-01-01', order: '1', timezone: 'America/Chicago' },
] as unknown as SyncableTrial[];

const items = (shows: Show[], at: string, trials = chicagoTrial) =>
  buildEntryCloseItems(shows, trials, new Date(at));

describe('buildEntryCloseItems', () => {
  it('says nothing for a published show whose entries have not opened yet', () => {
    // Dec 21: the old calendar-day rule said "Entries close in 6 days" here.
    expect(items([show()], '2026-12-21T18:00:00Z')).toEqual([]);
  });

  it('names an open show closing in 3 days in the show zone, with the card wording', () => {
    const [item] = items([show()], '2026-12-24T23:30:00Z');
    expect(item).toMatchObject({
      showId: 'show-1',
      kind: 'urgent',
      tier: 'soon',
      actionLabel: 'Review dates',
      text: 'Entries close in 3 days',
      href: '/shows/show-1?edit=true&editFocus=entry-dates',
    });
  });

  it('keeps the inclusive closing minute and says nothing after it', () => {
    expect(items([show()], '2026-12-27T23:00:59Z')).toHaveLength(1);
    expect(items([show()], '2026-12-27T23:01:00Z')).toEqual([]);
  });

  it('keeps the 14 and 7 day thresholds', () => {
    const far = show({ entryCloseDate: '2027-01-10' });
    expect(items([far], '2026-12-24T18:00:00Z')).toEqual([]);
    expect(items([far], '2026-12-30T18:00:00Z')[0]).toMatchObject({ kind: 'info', tier: 'later' });
  });

  it('says nothing while the show zone is unknown', () => {
    expect(items([show()], '2026-12-24T18:00:00Z', [])).toEqual([]);
  });

  it('prefers the zone stamped on the show', () => {
    expect(
      items([show({ entryWindowTimeZone: 'America/Chicago' })], '2026-12-24T18:00:00Z', [])
    ).toHaveLength(1);
  });

  it('says nothing when the dates are not set', () => {
    expect(
      items([show({ entryOpenDate: '', entryCloseDate: '' })], '2026-12-24T18:00:00Z')
    ).toEqual([]);
  });

  it('says nothing for a close-only window, like the Entry Forms status card (both dates or none)', () => {
    expect(items([show({ entryOpenDate: '' })], '2026-12-24T18:00:00Z')).toEqual([]);
  });

  it('survives an invalid stored zone: falls back instead of throwing, other shows still listed', () => {
    const bad = show({ id: 'show-bad', entryWindowTimeZone: 'Not/AZone' });
    expect(() => items([bad, show()], '2026-12-24T18:00:00Z')).not.toThrow();
    expect(items([bad, show()], '2026-12-24T18:00:00Z').map(i => i.showId)).toContain('show-1');
  });

  it('uses the fallback zone once the trials sync is ready, like the card', () => {
    const at = new Date('2026-12-24T18:00:00Z');
    expect(buildEntryCloseItems([show()], [], at, false)).toEqual([]);
    expect(buildEntryCloseItems([show()], [], at, true)).toHaveLength(1);
  });
});
