import { describe, expect, it } from 'vitest';
import type { OwnShowResult } from '@/features/at-show/myAtShowEntryDetails.helpers';
import type { SyncableShowEntry } from '@/store/entry-store-types';
import {
  daysUntil,
  defaultExhibitorTab,
  qualifiedLine,
  runCountLine,
  showPhase,
  todayRuns,
} from '../showStateCard';

const zone = 'America/Chicago';
const weekend = { startDate: '2026-12-26', endDate: '2026-12-27', timeZones: [zone] };
const at = (iso: string) => new Date(iso);

const trials = [
  { id: 't1', trialDate: '2026-12-26', timezone: zone },
  { id: 't2', trialDate: '2026-12-27', timezone: zone },
] as never;
const classes = [
  { id: 'today', trialId: 't1', time: '11:00 AM' },
  { id: 'early', trialId: 't1', time: '9:00 AM' },
  { id: 'tomorrow', trialId: 't2', time: '9:00 AM' },
] as never;

const entry = (over: Partial<SyncableShowEntry> = {}) =>
  ({ id: 'e1', classId: 'today', status: 'confirmed', ...over }) as SyncableShowEntry;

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

  it('counts the days until the first one', () => {
    expect(daysUntil('2026-12-26', zone, at('2026-12-20T12:00:00Z'))).toBe('In 6 days');
    expect(daysUntil('2026-12-26', zone, at('2026-12-25T12:00:00Z'))).toBe('Tomorrow');
  });
});

describe('todayRuns', () => {
  const now = at('2026-12-26T14:00:00Z');

  it('lists only today, accepted, unchecked, unrun runs, soonest first', () => {
    const rows = [
      entry({ id: 'later' }),
      entry({ id: 'first', classId: 'early', checkInStatus: 'no-status' }),
      entry({ id: 'in', checkInStatus: 'checked-in' }),
      entry({ id: 'pending', status: 'submitted' }),
      entry({ id: 'tomorrow', classId: 'tomorrow' }),
      // Done in the ring, result not released.
      entry({ id: 'finished', isFinished: true }),
      entry({ id: 'pulled', checkInStatus: 'pulled' }),
    ];
    const runs = todayRuns(rows, classes, trials, now);
    expect(runs?.unchecked.map(e => e.id)).toEqual(['first', 'later']);
    expect(runs?.total).toBe(4);
  });

  it('says nothing while a held run has no class or trial loaded', () => {
    expect(todayRuns([entry({ classId: 'unknown' })], classes, trials, now)).toBeNull();
    expect(todayRuns([entry()], classes, [], now)).toBeNull();
  });
});

describe('runCountLine', () => {
  it('counts only runs the exhibitor holds', () => {
    const rows = [
      entry(),
      entry({ status: 'submitted' }),
      entry({ status: 'waitlist' as never }),
      entry({ checkInStatus: 'pulled' }),
    ];
    expect(runCountLine(rows)).toBe('1 run');
  });
});

describe('qualifiedLine', () => {
  const own = (over: Partial<OwnShowResult>) =>
    ({
      isScored: true,
      resultStatus: 'qualified',
      finalPlacement: null,
      resultsReleasedAt: '2026-12-27T20:00:00Z',
      serverConfirmed: true,
      ...over,
    }) as OwnShowResult;

  it('counts released runs and placements only', () => {
    const rows = ['q', 'nq', 'held', 'absent'].map(id => entry({ id }));
    const results = new Map([
      ['q', own({ finalPlacement: 2 })],
      ['nq', own({ resultStatus: 'nq' })],
      ['held', own({ resultsReleasedAt: null, finalPlacement: 1 })],
      ['absent', own({ resultStatus: 'absent' })],
    ]);
    expect(qualifiedLine(rows, results)).toBe('1 of 2 runs qualified · 1 placement');
  });

  it('says nothing before any result is released', () => {
    expect(qualifiedLine([entry()], new Map())).toBeNull();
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
