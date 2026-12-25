import { describe, expect, it, vi } from 'vitest';
import { showFactory } from '@/test/utils/factories';
import type { Show } from '@/types/show-types';
import {
  isOpenShow,
  pickRailShows,
  readPinnedShowIds,
  truncateRailTitle,
  writePinnedShowIds,
} from '../currentShow';

const NOW = new Date('2026-10-15T16:00:00Z');
const make = (id: string, startDate: string, endDate = startDate, status = 'published') =>
  showFactory.build({
    id,
    name: id,
    startDate,
    endDate,
    status: status as Show['status'],
    entryWindowTimeZone: 'America/Chicago',
  });

const finished = make('finished', '2026-10-01', '2026-10-02');
const today = make('today', '2026-10-14', '2026-10-16');
const soon = make('soon', '2026-10-20');
const later = make('later', '2026-11-20');

const picks = (shows: Show[], pinned: string[] = []) =>
  pickRailShows(shows, pinned, NOW).map(pick => `${pick.reason}:${pick.show.id}`);

describe('pickRailShows', () => {
  it('lists nothing with no open show', () => {
    expect(picks([])).toEqual([]);
  });

  it('picks the next upcoming show when nothing is pinned', () => {
    expect(picks([later, soon])).toEqual(['next:soon']);
  });

  it('puts a show happening today first and adds no next show beside it', () => {
    expect(picks([soon, today])).toEqual(['today:today']);
  });

  it('lists up to two pins, soonest first', () => {
    expect(picks([later, soon], ['later', 'soon'])).toEqual(['pinned:soon', 'pinned:later']);
  });

  it('keeps today and the nearest pin, leaving the other pin for tomorrow', () => {
    expect(picks([today, soon, later], ['later', 'soon'])).toEqual(['today:today', 'pinned:soon']);
  });

  it('never lists a show twice when the pinned one is today', () => {
    expect(picks([today, soon], ['today', 'soon'])).toEqual(['today:today', 'pinned:soon']);
  });

  it('keeps a finished show until it is closed, ahead of the next one', () => {
    expect(picks([finished, soon])).toEqual(['finished:finished']);
  });

  it('gives a finished show the free slot beside one pin, and none beside two', () => {
    expect(picks([finished, soon], ['soon'])).toEqual(['pinned:soon', 'finished:finished']);
    expect(picks([finished, soon, later], ['soon', 'later'])).toEqual([
      'pinned:soon',
      'pinned:later',
    ]);
  });

  it('ignores a draft whose dates passed', () => {
    expect(picks([make('old-draft', '2026-09-01', '2026-09-02', 'draft'), soon])).toEqual([
      'next:soon',
    ]);
  });

  it('never gives the Today shortcut to a draft over a live show', () => {
    const draftToday = make('a-draft', '2026-10-13', '2026-10-16', 'draft');
    expect(picks([draftToday, today])).toEqual(['today:today']);
  });

  it('still offers a draft dated today when it is the only show', () => {
    expect(picks([make('draft', '2026-10-14', '2026-10-16', 'draft')])).toEqual(['next:draft']);
  });

  it('counts completed and cancelled shows as closed', () => {
    expect(isOpenShow(make('a', '2026-10-01', '2026-10-02', 'completed'))).toBe(false);
    expect(isOpenShow(make('b', '2026-10-20', '2026-10-20', 'cancelled'))).toBe(false);
    expect(isOpenShow(finished)).toBe(true);
  });
});

describe('pin memory', () => {
  it('reads a show pinned before there were two slots', () => {
    localStorage.setItem('myk9:current-show-choice', 'soon');
    expect(readPinnedShowIds()).toEqual(['soon']);
  });

  it('round-trips two ids and forgets the key when empty', () => {
    writePinnedShowIds(['a', 'b']);
    expect(readPinnedShowIds()).toEqual(['a', 'b']);
    writePinnedShowIds([]);
    expect(localStorage.getItem('myk9:current-show-choice')).toBeNull();
  });

  it('reads none, and writes silently, when storage throws', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    const spies = (['getItem', 'setItem', 'removeItem'] as const).map(method =>
      vi.spyOn(Storage.prototype, method).mockImplementation(blocked)
    );
    try {
      expect(readPinnedShowIds()).toEqual([]);
      expect(() => writePinnedShowIds(['x'])).not.toThrow();
      expect(() => writePinnedShowIds([])).not.toThrow();
    } finally {
      spies.forEach(spy => spy.mockRestore());
    }
  });
});

describe('truncateRailTitle', () => {
  it.each([
    ['Spring Trial', 'Spring Trial'],
    ['  Spring Trial  ', 'Spring Trial'],
    ['Heartland Spring Nosework Trial', 'Heartland Spring…'],
    ['Heartland Nosework Trial', 'Heartland Nosework…'],
    ['Supercalifragilisticexpialidocious', 'Supercalifragilist…'],
  ])('%s -> %s', (name, expected) => {
    expect(truncateRailTitle(name)).toBe(expected);
  });
});
