import { describe, expect, it } from 'vitest';
import { EntryStatus } from '@/types/show-registration-types';
import { buildDeskDays, tallyDogs } from './checkInDeskDay';
import type { PeopleRosterClassRow } from './peopleRoster';

const cls = (id: string, trialDate: string, cancelled = false) => ({
  id,
  name: id,
  trialDate,
  timezone: 'America/New_York',
  cancelled,
});

function row(
  dogId: string,
  checkInStatus: PeopleRosterClassRow['checkInStatus'],
  entry: { entryStatus?: EntryStatus; isScored?: boolean } = {}
): PeopleRosterClassRow {
  return {
    checkInStatus,
    sourceEntry: { dogId, entryStatus: EntryStatus.ACCEPTED, ...entry },
    sourceClass: { status: 'entered' },
  } as unknown as PeopleRosterClassRow;
}

describe('buildDeskDays', () => {
  const now = new Date('2026-07-08T16:00:00.000Z');

  it('opens on today when the show runs today', () => {
    const days = buildDeskDays([cls('a', '2026-07-07'), cls('b', '2026-07-08')], now);
    expect(days).toMatchObject({ today: '2026-07-08', fallback: '2026-07-08' });
    expect(days.all).toEqual(['2026-07-07', '2026-07-08']);
  });

  it('opens on the next day before the show and the last day after it', () => {
    expect(buildDeskDays([cls('a', '2026-07-10'), cls('b', '2026-07-11')], now)).toMatchObject({
      today: null,
      fallback: '2026-07-10',
    });
    expect(buildDeskDays([cls('a', '2026-07-01'), cls('b', '2026-07-02')], now).fallback).toBe(
      '2026-07-02'
    );
  });

  it('leaves out a day whose only class was cancelled', () => {
    expect(buildDeskDays([cls('a', '2026-07-09', true)], now).all).toEqual([]);
  });
});

describe('a cancelled class', () => {
  it('counts on no day but is still listed under its own', () => {
    const days = buildDeskDays(
      [cls('a', '2026-07-08'), cls('b', '2026-07-09', true)],
      new Date('2026-07-08T15:00:00Z')
    );
    expect(days.dayOfClass.has('b')).toBe(false);
    expect(days.dateOfClass.get('b')).toBe('2026-07-09');
    expect(days.all).toEqual(['2026-07-08']);
  });
});

describe('tallyDogs', () => {
  it('counts a dog as in only when every expected run is in, and as partly in otherwise', () => {
    expect(
      tallyDogs([
        row('done', 'checked-in'),
        row('done', 'at-gate'),
        row('partly', 'checked-in'),
        row('partly', 'no-status'),
        row('waiting', 'conflict'),
      ])
    ).toEqual({ total: 3, in: 1, partial: 1 });
  });

  it('leaves pulled and waitlisted dogs out, and counts a scored run as in', () => {
    expect(
      tallyDogs([
        row('pulled', 'pulled'),
        row('waitlisted', 'no-status', { entryStatus: EntryStatus.WAITLIST }),
        row('scored', 'no-status', { isScored: true }),
      ])
    ).toEqual({ total: 1, in: 1, partial: 0 });
  });
});
