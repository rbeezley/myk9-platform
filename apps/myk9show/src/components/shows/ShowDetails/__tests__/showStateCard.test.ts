import { describe, expect, it } from 'vitest';
import type { EnrichedShowEntry } from '@/hooks/useShowEntriesForUser';
import {
  daysUntil,
  defaultExhibitorTab,
  notCheckedInToday,
  qualifiedLine,
  showPhase,
} from '../showStateCard';

const zone = 'America/Chicago';
const weekend = { startDate: '2026-12-26', endDate: '2026-12-27', timeZone: zone };
const at = (iso: string) => new Date(iso);

const entry = (over: Partial<EnrichedShowEntry>) =>
  ({
    entryId: 'e1',
    trialDate: '2026-12-26',
    entryStatus: 'confirmed',
    hasResult: false,
    ...over,
  }) as EnrichedShowEntry;

describe('showPhase', () => {
  it.each([
    ['2026-12-25T23:00:00-06:00', 'before'],
    ['2026-12-26T00:30:00-06:00', 'today'],
    ['2026-12-27T23:00:00-06:00', 'today'],
    ['2026-12-28T00:30:00-06:00', 'completed'],
  ])('at %s is %s, by the trial zone', (now, phase) => {
    expect(showPhase({ ...weekend, now: at(now) })).toBe(phase);
  });

  it('says nothing for a cancelled or undated show', () => {
    const now = at('2026-12-26T12:00:00Z');
    expect(showPhase({ ...weekend, status: 'cancelled', now })).toBeUndefined();
    expect(showPhase({ startDate: '', timeZone: zone, now })).toBeUndefined();
  });

  it('counts the days until the first one', () => {
    expect(daysUntil('2026-12-26', zone, at('2026-12-20T12:00:00Z'))).toBe('In 6 days');
    expect(daysUntil('2026-12-26', zone, at('2026-12-25T12:00:00Z'))).toBe('Tomorrow');
  });
});

describe('notCheckedInToday', () => {
  it('counts only today, accepted, unchecked, unrun entries', () => {
    const rows = [
      entry({ entryId: 'waiting' }),
      entry({ entryId: 'noStatus', checkInStatus: 'no-status' }),
      entry({ entryId: 'in', checkInStatus: 'checked-in' }),
      entry({ entryId: 'pending', entryStatus: 'submitted' }),
      entry({ entryId: 'tomorrow', trialDate: '2026-12-27' }),
      entry({ entryId: 'run', hasResult: true }),
    ];
    const waiting = notCheckedInToday(rows, zone, at('2026-12-26T14:00:00Z'));
    expect(waiting.map(e => e.entryId)).toEqual(['waiting', 'noStatus']);
  });
});

describe('qualifiedLine', () => {
  const released = (qualified: boolean, placement?: number) =>
    entry({ result: { qualified, isReleased: true, ...(placement ? { placement } : {}) } });

  it('counts released runs and placements only', () => {
    const unreleased = entry({ result: { qualified: true, isReleased: false, placement: 1 } });
    expect(qualifiedLine([released(true, 2), released(false), unreleased])).toBe(
      '1 of 2 runs qualified · 1 placement'
    );
  });

  it('says nothing before any result is released', () => {
    expect(qualifiedLine([entry({})])).toBeNull();
  });
});

describe('defaultExhibitorTab', () => {
  const base = { holdsEntry: true, hasEntryHistory: true, hasWaitlistPlace: false };

  it.each([
    ['an entry before the show', { ...base, phase: 'before' as const }, 'my-entries'],
    ['an entry on a show day', { ...base, phase: 'today' as const }, 'my-entries'],
    ['finished runs', { ...base, phase: 'completed' as const, holdsEntry: false }, 'results'],
    [
      'a place alone, afterwards',
      {
        phase: 'completed' as const,
        holdsEntry: false,
        hasEntryHistory: false,
        hasWaitlistPlace: true,
      },
      'my-entries',
    ],
    [
      'no entry, admitted to Ringside',
      {
        phase: 'today' as const,
        holdsEntry: false,
        hasEntryHistory: false,
        hasWaitlistPlace: false,
      },
      'schedule',
    ],
  ])('opens %s on the right tab', (_, input, tab) => {
    expect(defaultExhibitorTab(input)).toBe(tab);
  });
});
