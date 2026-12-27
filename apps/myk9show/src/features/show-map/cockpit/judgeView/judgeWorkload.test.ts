import { describe, expect, it } from 'vitest';

import type { JudgeDayCapacity } from '@/types/waitlist-types';

import { judgeDayLoad, type LoadClass } from './judgeWorkload';

const classById = new Map<string, LoadClass>([
  ['a', { entryCount: 60, cancelled: false }],
  ['b', { entryCount: 38, cancelled: false }],
  ['c', { entryCount: 42, cancelled: false }],
  ['x', { entryCount: 9, cancelled: true }],
]);

const serverDay: JudgeDayCapacity = {
  judgeId: 'j1',
  judgeName: 'Susan Smith',
  showDate: '2027-03-06',
  capacity: 125,
  confirmedCount: 101,
  waitlistCount: 2,
  mailInReserved: 0,
  availableSpots: 24,
  classIds: ['a', 'b'],
  classNames: [],
};

const load = (over: Partial<Parameters<typeof judgeDayLoad>[0]> = {}) =>
  judgeDayLoad({
    classIds: ['a', 'b'],
    classById,
    serverDay,
    figuresCurrent: true,
    defaultLimit: 125,
    ...over,
  });

describe('judgeDayLoad (MYK9-3662)', () => {
  it("shows the server's figure, held spots included, with the waiting count", () => {
    expect(load()).toEqual({ entries: 101, limit: 125, waiting: 2, full: false, over: 0 });
  });

  it('projects added classes and warns past the limit', () => {
    expect(load({ addedClassIds: ['c'] })).toMatchObject({ entries: 143, full: true, over: 18 });
  });

  it('follows a move that has not synced yet', () => {
    expect(load({ classIds: ['a'] })).toMatchObject({ entries: 63 });
    expect(load({ classIds: ['a', 'b', 'c'] })).toMatchObject({ entries: 143 });
  });

  it('is Full exactly at the limit', () => {
    expect(load({ serverDay: { ...serverDay, confirmedCount: 125 } })).toMatchObject({
      full: true,
      over: 0,
    });
  });

  it("uses the show's limit for a judge with no classes on the day yet", () => {
    expect(load({ serverDay: undefined, classIds: [], addedClassIds: ['c', 'x'] })).toEqual({
      entries: 42,
      limit: 125,
      waiting: 0,
      full: false,
      over: 0,
    });
  });

  it('counts with no limit when the figures cannot be read', () => {
    expect(load({ figuresCurrent: false })).toEqual({
      entries: 98,
      limit: null,
      waiting: 0,
      full: false,
      over: 0,
    });
  });
});

describe('judgeDayLoad when the entries are not read (MYK9-3662)', () => {
  const unread = new Map(classById).set('c', { entryCount: null, cancelled: false });

  it('does not count an unread class as empty', () => {
    expect(load({ classById: unread, addedClassIds: ['c'] })).toMatchObject({
      entries: null,
      full: false,
      over: 0,
    });
  });

  it("still shows the server's figure when nothing has moved", () => {
    // `a` is one of this judge's own classes; the server already counted it.
    const ownUnread = new Map(classById).set('a', { entryCount: null, cancelled: false });

    expect(load({ classById: ownUnread }).entries).toBe(101);
  });
});
