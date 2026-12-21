import { describe, expect, it } from 'vitest';
import type { Show } from '@/types/show-types';
import { makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import { groupEntriesByShow } from './groupEntriesByShow';
import {
  buildFollowedClubShows,
  FOLLOWED_SHOWS_LIMIT,
  hasUpcomingShow,
  isDiscoveryAllowed,
  type DiscoveryGate,
} from './followedClubShows';

// Monday 4 January 2027, midday Central.
const TODAY = new Date('2027-01-04T18:00:00Z');

function show(over: Partial<Show> & { id: string }): Show {
  return {
    name: `Show ${over.id}`,
    clubId: 'club-1',
    clubName: 'Heartland Scent Work Club',
    organization: 'Heartland Scent Work Club',
    status: 'published',
    startDate: '2027-03-06',
    endDate: '2027-03-07',
    location: 'Expo Hall',
    city: 'Kansas City',
    state: 'MO',
    entryOpenDate: '2027-01-01',
    entryCloseDate: '2027-02-20',
    entryWindowTimeZone: 'America/Chicago',
    ...over,
  } as Show;
}

const FOLLOWED = new Set(['club-1']);

function lists(shows: Show[], exclude: ReadonlySet<string> = new Set()) {
  return buildFollowedClubShows(shows, FOLLOWED, exclude, TODAY);
}

describe('buildFollowedClubShows (MYK9-3294 phase 6)', () => {
  it('splits followed clubs’ shows into open now and opening soon, soonest first', () => {
    const result = lists([
      show({ id: 'late', entryCloseDate: '2027-02-20' }),
      show({ id: 'early', entryCloseDate: '2027-01-20' }),
      show({ id: 'soon', entryOpenDate: '2027-02-01', entryCloseDate: '2027-03-20' }),
    ]);
    expect(result.openNow.map(row => row.showId)).toEqual(['early', 'late']);
    expect(result.openingSoon.map(row => row.showId)).toEqual(['soon']);
    expect(result.openNow[0]).toMatchObject({
      showName: 'Show early',
      details: 'Heartland Scent Work Club · Sat–Sun, Mar 6–7 · Kansas City, MO',
    });
    expect(result.openNow[0].window).toMatch(/^Entries close Jan 20, 2027 at /);
    expect(result.openingSoon[0].window).toMatch(/^Entries open Feb 1, 2027 at /);
  });

  it('leaves out other clubs, drafts, closed shows, unset windows and shows already entered', () => {
    const result = lists(
      [
        show({ id: 'other', clubId: 'club-2' }),
        show({ id: 'draft', status: 'draft' }),
        show({ id: 'closed', entryCloseDate: '2027-01-02' }),
        show({ id: 'unset', entryOpenDate: '' }),
        show({ id: 'entered' }),
      ],
      new Set(['entered'])
    );
    expect(result).toEqual({ openNow: [], openingSoon: [] });
  });

  it('keeps each list short; Find Shows has the rest', () => {
    const many = Array.from({ length: FOLLOWED_SHOWS_LIMIT + 2 }, (_, i) => show({ id: `s${i}` }));
    expect(lists(many).openNow).toHaveLength(FOLLOWED_SHOWS_LIMIT);
  });
});

describe('hasUpcomingShow', () => {
  const groups = (now: Date, extra = {}) =>
    groupEntriesByShow(toOrders([makeRow({ classes: [makeClass()], ...extra })], now));

  it('is true until the show ends and false after', () => {
    expect(hasUpcomingShow(groups(NOW), NOW)).toBe(true);
    const later = new Date('2026-11-10T17:00:00Z');
    expect(hasUpcomingShow(groups(later), later)).toBe(false);
  });

  it('does not count a cancelled show as upcoming', () => {
    expect(hasUpcomingShow(groups(NOW, { isShowCancelled: true }), NOW)).toBe(false);
  });
});

describe('isDiscoveryAllowed', () => {
  const open: DiscoveryGate = {
    source: 'confirmed',
    selectedTab: 'all',
    selectedStatus: 'any',
    hasWaitlistPositions: false,
    mayHaveDrawRequests: false,
  };

  it('allows a confirmed read with nothing narrowing the page', () => {
    expect(isDiscoveryAllowed(open)).toBe(true);
    expect(isDiscoveryAllowed({ ...open, source: 'confirmed-move-up-link-unavailable' })).toBe(
      true
    );
  });

  it('never claims "no upcoming entries" from an offline or failed read', () => {
    expect(isDiscoveryAllowed({ ...open, source: 'replica-offline' })).toBe(false);
    expect(isDiscoveryAllowed({ ...open, source: 'replica-after-error' })).toBe(false);
  });

  it('stays quiet under a filter, a wait-list place or a draw request', () => {
    expect(isDiscoveryAllowed({ ...open, selectedTab: 'completed' })).toBe(false);
    expect(isDiscoveryAllowed({ ...open, selectedStatus: 'pending' })).toBe(false);
    expect(isDiscoveryAllowed({ ...open, hasWaitlistPositions: true })).toBe(false);
    expect(isDiscoveryAllowed({ ...open, mayHaveDrawRequests: true })).toBe(false);
  });
});
