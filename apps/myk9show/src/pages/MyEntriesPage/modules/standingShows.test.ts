import { describe, expect, it } from 'vitest';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { DrawRequestLine } from './drawRequestsRead';
import {
  groupStandingsByShow,
  showKeyOfPlace,
  standingNotes,
  standingOnlyShows,
} from './standingShows';

const TODAY = new Date(2026, 9, 24).getTime();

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

describe('standingShows (MYK9-3433 step 5)', () => {
  it('groups places by show and dates the show from its trial days', () => {
    const shows = groupStandingsByShow([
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
    const shows = groupStandingsByShow([
      place({ id: 'x', showId: null, showName: 'Unknown' }),
      place({ id: 'y', showId: 'show-late', trialDate: '2026-12-01' }),
      place({ id: 'z', showId: 'show-early', trialDate: '2026-11-01' }),
      place({ id: 'w', showId: 'show-entered', trialDate: '2026-10-30' }),
    ]);
    const split = standingOnlyShows(shows, new Set(['show-entered']), TODAY);
    expect(split.upcoming.map(show => show.key)).toEqual([
      'show-early',
      'show-late',
      'show-name:Unknown',
    ]);
    expect(split.past).toEqual([]);
  });

  it('finds the show holding a linked place', () => {
    const shows = groupStandingsByShow([place({ id: 'wl-9' })]);
    expect(showKeyOfPlace(shows, 'wl-9')).toBe('show-fall');
    expect(showKeyOfPlace(shows, 'other')).toBeNull();
    expect(showKeyOfPlace(shows, null)).toBeNull();
  });

  it('puts draw entries in their show beside its places, and dates them from the trial day', () => {
    const line = (overrides: Partial<DrawRequestLine>): DrawRequestLine => ({
      id: 'r1',
      status: 'requested',
      dogName: 'Juno',
      className: 'Interior Novice',
      trialName: 'Sat',
      offerStatus: null,
      showName: 'Fall Trial',
      unsuccessful: false,
      showId: 'show-fall',
      trialDate: '2026-11-09',
      ...overrides,
    });
    const shows = groupStandingsByShow(
      [place({ id: 'a', trialDate: '2026-11-08' })],
      [line({}), line({ id: 'r2', showId: null, showName: '', trialDate: '2026-09-01' })]
    );
    const fall = shows.get('show-fall')!;
    expect(fall.drawLines.map(l => l.id)).toEqual(['r1']);
    expect(fall.showEndDate).toEqual(new Date(2026, 10, 9));
    expect(standingNotes(fall, new Date(TODAY))).toEqual(['On a waitlist', 'In a random draw']);
    // A draw that has run says its outcome inside the row, not "In a random draw".
    const drawn = groupStandingsByShow([], [line({ status: 'waitlisted' })]);
    expect(standingNotes(drawn.get('show-fall'), new Date(TODAY))).toEqual([]);
    // An unreadable show is named as not published; a show whose last day has passed is past.
    const split = standingOnlyShows(shows, new Set(), TODAY);
    expect(split.past.map(show => show.showName)).toEqual(['Show not published yet']);
    expect(split.upcoming.map(show => show.key)).toEqual(['show-fall']);
  });
});
