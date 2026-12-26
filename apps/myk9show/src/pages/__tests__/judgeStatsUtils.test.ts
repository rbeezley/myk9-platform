import { describe, it, expect } from 'vitest';
import {
  deriveJudgeDashboardStats,
  splitJudgeAssignments,
  localIsoDate,
  currentDateInTimeZone,
  zonedWallTimeToInstant,
  type JudgeClass,
} from '../judgeStatsUtils';

const NOW = new Date('2026-05-03T14:00:00Z').getTime();

const makeClass = (overrides: Partial<JudgeClass> = {}): JudgeClass => ({
  id: '1',
  showId: 'show-1',
  trialId: 'trial-1',
  classId: 'class-1',
  name: 'Interior Novice A',
  element: 'Interior',
  level: 'Novice',
  trialDate: '2026-05-03',
  trialTimezone: 'America/New_York',
  scheduledTime: new Date(NOW + 30 * 60000),
  ringNumber: 1,
  totalEntries: 10,
  checkedInEntries: 0,
  completedEntries: 0,
  status: 'pending',
  ...overrides,
});

describe('current and next class (MYK9-3596)', () => {
  // An untimed class carries a midnight placeholder that sorts ahead of every real time.
  const untimed = (overrides: Partial<JudgeClass> = {}) =>
    makeClass({
      id: 'untimed',
      scheduledTime: new Date(NOW - 10 * 3_600_000),
      hasStartTime: false,
      ...overrides,
    });

  it('names no next class and no countdown when every class is untimed', () => {
    const stats = deriveJudgeDashboardStats([untimed({ id: 'a' }), untimed({ id: 'b' })], NOW);
    expect(stats.nextClass).toBeUndefined();
    expect(stats.minutesUntilNext).toBeNull();
    expect(stats.ringsideShowId).toBe('show-1');
  });

  it('counts down to the timed class, not the untimed one that sorts first', () => {
    const stats = deriveJudgeDashboardStats([untimed(), makeClass({ id: 'timed' })], NOW);
    expect(stats.nextClass?.id).toBe('timed');
    expect(stats.minutesUntilNext).toBe(30);
  });

  it('counts down to nothing while a class is in progress, and opens its show', () => {
    const running = makeClass({ id: 'running', showId: 'show-2', status: 'in-progress' });
    const stats = deriveJudgeDashboardStats([untimed(), makeClass(), running], NOW);
    expect(stats.nextClass).toBeUndefined();
    expect(stats.minutesUntilNext).toBeNull();
    expect(stats.ringsideShowId).toBe('show-2');
  });

  it('offers no Ringside shortcut when two shows could be meant', () => {
    const bothUntimed = [untimed({ id: 'a' }), untimed({ id: 'b', showId: 'show-2' })];
    expect(deriveJudgeDashboardStats(bothUntimed, NOW).ringsideShowId).toBeNull();
    const bothRunning = [
      makeClass({ id: 'a', status: 'in-progress' }),
      makeClass({ id: 'b', showId: 'show-2', status: 'in-progress' }),
    ];
    expect(deriveJudgeDashboardStats(bothRunning, NOW).ringsideShowId).toBeNull();
  });

  it('offers no shortcut when another show has an untimed class that could come first', () => {
    const stats = deriveJudgeDashboardStats(
      [untimed(), makeClass({ id: 'timed', showId: 'show-2' })],
      NOW
    );
    expect(stats.nextClass?.id).toBe('timed');
    expect(stats.ringsideShowId).toBeNull();
  });

  it('picks the next class by instant across trial time zones', () => {
    // 09:00 in Los Angeles is later than 10:00 in New York.
    const west = makeClass({
      id: 'west',
      showId: 'show-2',
      trialTimezone: 'America/Los_Angeles',
      scheduledTime: zonedWallTimeToInstant('2026-05-03', '09:00:00', 'America/Los_Angeles'),
    });
    const east = makeClass({
      id: 'east',
      scheduledTime: zonedWallTimeToInstant('2026-05-03', '10:30:00', 'America/New_York'),
    });
    const stats = deriveJudgeDashboardStats([west, east], NOW);
    expect(stats.nextClass?.id).toBe('east');
    expect(stats.minutesUntilNext).toBe(30);
    expect(stats.ringsideShowId).toBe('show-1');
  });
});

describe('deriveJudgeDashboardStats', () => {
  it('returns all zeros/nulls for empty assignments', () => {
    const stats = deriveJudgeDashboardStats([], NOW);
    expect(stats.completedCount).toBe(0);
    expect(stats.totalEntries).toBe(0);
    expect(stats.judgedEntries).toBe(0);
    expect(stats.entryCountsStatus).toBe('complete');
    expect(stats.completionRate).toBeNull();
    expect(stats.nextClass).toBeUndefined();
    expect(stats.minutesUntilNext).toBeNull();
  });

  it('counts completed classes correctly', () => {
    const classes = [
      makeClass({ id: '1', status: 'completed' }),
      makeClass({ id: '2', status: 'pending' }),
      makeClass({ id: '3', status: 'completed' }),
    ];
    const { completedCount } = deriveJudgeDashboardStats(classes, NOW);
    expect(completedCount).toBe(2);
  });

  it('sums totalEntries and judgedEntries across all classes', () => {
    const classes = [
      makeClass({ id: '1', totalEntries: 10, completedEntries: 4 }),
      makeClass({ id: '2', totalEntries: 20, completedEntries: 10 }),
    ];
    const { totalEntries, judgedEntries } = deriveJudgeDashboardStats(classes, NOW);
    expect(totalEntries).toBe(30);
    expect(judgedEntries).toBe(14);
  });

  it('computes completionRate as percentage rounded to nearest integer', () => {
    const classes = [makeClass({ totalEntries: 3, completedEntries: 1 })];
    const { completionRate } = deriveJudgeDashboardStats(classes, NOW);
    expect(completionRate).toBe(33);
  });

  it('returns null completionRate when totalEntries is zero', () => {
    const classes = [makeClass({ totalEntries: 0, completedEntries: 0 })];
    const { completionRate } = deriveJudgeDashboardStats(classes, NOW);
    expect(completionRate).toBeNull();
  });

  it('does not report snapshot totals while canonical entry counts are unavailable', () => {
    const classes = [
      makeClass({ totalEntries: 20, completedEntries: 5, entryCountsAvailable: false }),
    ];
    const { totalEntries, judgedEntries, completionRate, entryCountsStatus } =
      deriveJudgeDashboardStats(classes, NOW);
    expect(totalEntries).toBeNull();
    expect(judgedEntries).toBeNull();
    expect(completionRate).toBeNull();
    expect(entryCountsStatus).toBe('unavailable');
  });

  it('sums available entry counts and labels a cold class as partial', () => {
    const classes = [
      makeClass({ id: 'warm', totalEntries: 10, completedEntries: 4 }),
      makeClass({ id: 'cold', totalEntries: 20, completedEntries: 5, entryCountsAvailable: false }),
    ];

    const stats = deriveJudgeDashboardStats(classes, NOW);

    expect(stats.totalEntries).toBe(10);
    expect(stats.judgedEntries).toBe(4);
    expect(stats.completionRate).toBe(40);
    expect(stats.entryCountsStatus).toBe('partial');
    expect(stats.entryCountsAvailableAssignments).toBe(1);
    expect(stats.entryCountsAssignmentCount).toBe(2);
  });

  it('picks the earliest non-completed class as nextClass', () => {
    const classes = [
      makeClass({
        id: '1',
        name: 'Later',
        scheduledTime: new Date(NOW + 90 * 60000),
        status: 'pending',
      }),
      makeClass({
        id: '2',
        name: 'Sooner',
        scheduledTime: new Date(NOW + 30 * 60000),
        status: 'pending',
      }),
      makeClass({
        id: '3',
        name: 'Completed',
        scheduledTime: new Date(NOW + 10 * 60000),
        status: 'completed',
      }),
    ];
    const { nextClass } = deriveJudgeDashboardStats(classes, NOW);
    expect(nextClass?.name).toBe('Sooner');
  });

  it('returns null nextClass when all classes are completed', () => {
    const classes = [makeClass({ status: 'completed' })];
    const { nextClass, minutesUntilNext } = deriveJudgeDashboardStats(classes, NOW);
    expect(nextClass).toBeUndefined();
    expect(minutesUntilNext).toBeNull();
  });

  it('computes minutesUntilNext correctly', () => {
    const classes = [makeClass({ scheduledTime: new Date(NOW + 45 * 60000), status: 'pending' })];
    const { minutesUntilNext } = deriveJudgeDashboardStats(classes, NOW);
    expect(minutesUntilNext).toBe(45);
  });

  it('clamps minutesUntilNext to 0 for past classes', () => {
    const classes = [makeClass({ scheduledTime: new Date(NOW - 10 * 60000) })];
    const { minutesUntilNext } = deriveJudgeDashboardStats(classes, NOW);
    expect(minutesUntilNext).toBe(0);
  });
});

describe('localIsoDate', () => {
  it('formats the local calendar date as yyyy-mm-dd with zero padding', () => {
    // Construct from local-time parts so the expectation holds in any timezone.
    const epoch = new Date(2026, 0, 5, 9, 30).getTime(); // Jan 5, 2026 local
    expect(localIsoDate(epoch)).toBe('2026-01-05');
  });
});

describe('currentDateInTimeZone', () => {
  it('returns the show-local date, which can differ from UTC near midnight', () => {
    // 02:00Z on May 3 is still May 2 in New York (UTC-4 in May).
    const epoch = new Date('2026-05-03T02:00:00Z').getTime();
    expect(currentDateInTimeZone(epoch, 'America/New_York')).toBe('2026-05-02');
    expect(currentDateInTimeZone(epoch, 'Asia/Tokyo')).toBe('2026-05-03');
  });

  it('falls back to device-local date on an invalid timezone', () => {
    const epoch = new Date(2026, 0, 5, 9, 30).getTime();
    expect(currentDateInTimeZone(epoch, 'Not/AZone')).toBe('2026-01-05');
  });
});

describe('zonedWallTimeToInstant', () => {
  it('is right in the early morning of a daylight-saving change day (MYK9-3601)', () => {
    expect(zonedWallTimeToInstant('2027-03-14', '07:30:00', 'America/Chicago')).toEqual(
      new Date('2027-03-14T12:30:00Z')
    );
    expect(zonedWallTimeToInstant('2027-11-07', '07:30', 'America/Chicago')).toEqual(
      new Date('2027-11-07T13:30:00Z')
    );
  });

  it('resolves a wall time in a western zone to the correct UTC instant (DST)', () => {
    // 09:00 on Jun 10 in Chicago is CDT (UTC-5) → 14:00 UTC.
    expect(zonedWallTimeToInstant('2026-06-10', '09:00:00', 'America/Chicago')).toEqual(
      new Date('2026-06-10T14:00:00Z')
    );
  });

  it('resolves a wall time in a standard-time (non-DST) date', () => {
    // 09:00 on Jan 10 in Chicago is CST (UTC-6) → 15:00 UTC.
    expect(zonedWallTimeToInstant('2026-01-10', '09:00:00', 'America/Chicago')).toEqual(
      new Date('2026-01-10T15:00:00Z')
    );
  });

  it('resolves a wall time in an eastern (UTC+) zone', () => {
    // 09:00 on Jun 10 in Tokyo is JST (UTC+9) → 00:00 UTC.
    expect(zonedWallTimeToInstant('2026-06-10', '09:00:00', 'Asia/Tokyo')).toEqual(
      new Date('2026-06-10T00:00:00Z')
    );
  });

  it('falls back to a device-local parse on an invalid timezone', () => {
    expect(zonedWallTimeToInstant('2026-06-10', '09:00:00', 'Not/AZone')).toEqual(
      new Date('2026-06-10T09:00:00')
    );
  });
});

describe('splitJudgeAssignments', () => {
  // 14:00Z on May 3 is May 3 in both NY and Tokyo — unambiguous baseline.
  it('buckets assignments into today, upcoming, and completed', () => {
    const todayPending = makeClass({ id: 't1', trialDate: '2026-05-03', status: 'pending' });
    const todayDone = makeClass({ id: 't2', trialDate: '2026-05-03', status: 'completed' });
    const future = makeClass({ id: 'f1', trialDate: '2026-05-10', status: 'pending' });
    const pastDone = makeClass({ id: 'p1', trialDate: '2026-04-20', status: 'completed' });

    const buckets = splitJudgeAssignments([todayPending, todayDone, future, pastDone], NOW);

    expect(buckets.today.map(c => c.id)).toEqual(['t1', 't2']);
    expect(buckets.upcoming.map(c => c.id)).toEqual(['f1']);
    expect(buckets.completed.map(c => c.id)).toEqual(['t2', 'p1']);
  });

  it('returns empty buckets for no assignments', () => {
    const buckets = splitJudgeAssignments([], NOW);
    expect(buckets.today).toEqual([]);
    expect(buckets.upcoming).toEqual([]);
    expect(buckets.completed).toEqual([]);
  });

  it('keeps past non-completed assignments reachable via the completed bucket', () => {
    const pastPending = makeClass({ id: 'p1', trialDate: '2026-04-20', status: 'pending' });
    const buckets = splitJudgeAssignments([pastPending], NOW);
    expect(buckets.today).toEqual([]);
    expect(buckets.upcoming).toEqual([]);
    expect(buckets.completed.map(c => c.id)).toEqual(['p1']);
  });

  it('buckets each class against today in its OWN trial timezone', () => {
    // 02:00Z: it is May 2 in New York but already May 3 in Tokyo.
    const now = new Date('2026-05-03T02:00:00Z').getTime();
    const nyToday = makeClass({
      id: 'ny',
      trialDate: '2026-05-02',
      trialTimezone: 'America/New_York',
    });
    const tokyoToday = makeClass({
      id: 'tokyo',
      trialDate: '2026-05-03',
      trialTimezone: 'Asia/Tokyo',
    });

    const buckets = splitJudgeAssignments([nyToday, tokyoToday], now);

    // Both are "today" in their own zone; a device-local-only split would have
    // mis-bucketed at least one of them.
    expect(buckets.today.map(c => c.id).sort()).toEqual(['ny', 'tokyo']);
    expect(buckets.upcoming).toEqual([]);
  });
});
