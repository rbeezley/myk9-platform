import { describe, expect, it } from 'vitest';
import { daysUntil, defaultExhibitorTab, entryHistoryFor, showPhase } from '../showStateCard';

const zone = 'America/Chicago';
const weekend = { startDate: '2026-12-26', endDate: '2026-12-27', timeZones: [zone] };
const at = (iso: string) => new Date(iso);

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
    expect(showPhase({ startDate: '', timeZones: [zone], now })).toBeUndefined();
  });

  it('at a mixed-zone show is over only when every trial zone is past it', () => {
    const timeZones = ['America/New_York', 'America/Los_Angeles'];
    // Past midnight in New York, still the last day in Los Angeles.
    const late = at('2026-12-28T06:00:00Z');
    expect(showPhase({ ...weekend, timeZones, now: late })).toBe('today');
    // The first day has begun in New York only.
    const early = at('2026-12-26T06:00:00Z');
    expect(showPhase({ ...weekend, timeZones, now: early })).toBe('today');
  });

  it('counts down from the trial zone furthest ahead', () => {
    // Midnight has passed in New York only.
    const now = at('2026-12-25T06:00:00Z');
    expect(daysUntil('2026-12-26', ['America/Los_Angeles', 'America/New_York'], now)).toBe(
      'Tomorrow'
    );
  });

  it('counts the days until the first one', () => {
    expect(daysUntil('2026-12-26', [zone], at('2026-12-20T12:00:00Z'))).toBe('In 6 days');
    expect(daysUntil('2026-12-26', [zone], at('2026-12-25T12:00:00Z'))).toBe('Tomorrow');
  });
});

describe('entryHistoryFor', () => {
  it('reads a waitlisted row as a place in line, not a run', () => {
    expect(entryHistoryFor([{ status: 'waitlisted' }], false)).toEqual({
      hasEntryHistory: false,
      hasWaitlistPlace: true,
    });
    expect(entryHistoryFor([{ status: 'waitlisted' }, { status: 'accepted' }], false)).toEqual({
      hasEntryHistory: true,
      hasWaitlistPlace: true,
    });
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
