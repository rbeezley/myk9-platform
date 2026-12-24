import { describe, expect, it } from 'vitest';
import type { WaitListEntry } from '@/types/waitlist-types';
import { groupWaitlistPlacesByShow, showKeyOfPlace, waitlistOnlyShows } from './waitlistShowPlaces';

const place = (overrides: Partial<WaitListEntry>): WaitListEntry => ({
  id: 'wl-1',
  classId: 'class-1',
  className: 'Container Novice A',
  showName: 'Fall Trial',
  showId: 'show-fall',
  exhibitorId: 'exhibitor-1',
  exhibitorName: 'Ada Handler',
  dogId: null,
  dogName: 'Scout',
  handlerId: null,
  position: 1,
  status: 'waiting',
  joinedVia: 'online',
  offeredAt: null,
  offerExpiresAt: null,
  promotedEntryId: null,
  createdAt: '2026-10-01T10:00:00.000Z',
  ...overrides,
});

describe('waitlistShowPlaces (MYK9-3433 step 5)', () => {
  it('groups places by show and dates the show from its trial days', () => {
    const shows = groupWaitlistPlacesByShow([
      place({ id: 'a', trialDate: '2026-11-08' }),
      place({ id: 'b', trialDate: '2026-11-07' }),
      place({ id: 'c', showId: null, showName: 'Show not published', trialDate: 'bad' }),
    ]);
    const fall = shows.get('show-fall')!;
    expect(fall.places.map(p => p.id)).toEqual(['a', 'b']);
    expect(fall.showDate).toEqual(new Date(2026, 10, 7));
    expect(fall.showEndDate).toEqual(new Date(2026, 10, 8));
    const unnamed = shows.get('show-name:Show not published')!;
    expect(unnamed.showId).toBeNull();
    expect(unnamed.showDate).toBeUndefined();
  });

  it('lists only the shows no entry group holds, soonest first, undated last', () => {
    const shows = groupWaitlistPlacesByShow([
      place({ id: 'x', showId: null, showName: 'Unknown' }),
      place({ id: 'y', showId: 'show-late', trialDate: '2026-12-01' }),
      place({ id: 'z', showId: 'show-early', trialDate: '2026-11-01' }),
      place({ id: 'w', showId: 'show-entered', trialDate: '2026-10-30' }),
    ]);
    expect(waitlistOnlyShows(shows, new Set(['show-entered'])).map(show => show.key)).toEqual([
      'show-early',
      'show-late',
      'show-name:Unknown',
    ]);
  });

  it('finds the show holding a linked place', () => {
    const shows = groupWaitlistPlacesByShow([place({ id: 'wl-9' })]);
    expect(showKeyOfPlace(shows, 'wl-9')).toBe('show-fall');
    expect(showKeyOfPlace(shows, 'other')).toBeNull();
    expect(showKeyOfPlace(shows, null)).toBeNull();
  });
});
