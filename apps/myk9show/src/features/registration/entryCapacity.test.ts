/**
 * MYK9-3666: the spots staff are held to, rule by rule as `evaluate_entry_capacity` decides them
 * for an organizer or show desk entry.
 */
import { describe, expect, it } from 'vitest';
import { countEntry, isJudgeDayFull, staffLimitsFromServer } from './entryCapacity';

type Row = Parameters<typeof staffLimitsFromServer>[0][number];

const row = (over: Partial<Record<keyof Row, unknown>> = {}): Row =>
  ({
    class_id: 'c1',
    class_max_entries: 0,
    class_entry_count: 0,
    class_remaining: null,
    class_full: false,
    allow_waitlist: true,
    self_service_block: null,
    judge_id: null,
    show_date: null,
    day_capacity: null,
    day_taken: null,
    day_mail_in_reserved: null,
    day_remaining: null,
    show_remaining: null,
    ...over,
  }) as Row;
const judge = (id: string, capacity: number | null, taken: number | null, reserved = 0) => ({
  judge_id: id,
  show_date: '2027-03-06',
  day_capacity: capacity,
  day_taken: taken,
  day_mail_in_reserved: reserved,
  day_remaining: Math.max(0, (capacity ?? 0) - (taken ?? 0) - reserved),
});
const isFull = (...rows: Row[]) => countEntry(staffLimitsFromServer(rows), []).isFull('c1');

describe('staffLimitsFromServer', () => {
  it('a class with no limit, judge or show total is never full', () => {
    expect(isFull(row())).toBe(false);
  });

  it('is full at the class limit, the show total or any one judge day', () => {
    expect(isFull(row({ class_remaining: 0, class_full: true }))).toBe(true);
    expect(isFull(row({ show_remaining: 0 }))).toBe(true);
    expect(isFull(row(judge('j1', 100, 0)), row(judge('j2', 10, 10)))).toBe(true);
    expect(isFull(row(judge('j1', 100, 0)), row(judge('j2', 10, 9)))).toBe(false);
  });

  it('counts the mail-in reserve as room, and a missing capacity as full', () => {
    expect(isFull(row(judge('j1', 10, 5, 5)))).toBe(false);
    expect(isFull(row(judge('j1', null, null)))).toBe(true);
  });

  it('tells a full judge day from another full limit', () => {
    const limits = staffLimitsFromServer([row({ ...judge('j1', 10, 5, 5), show_remaining: 0 })]);
    expect(isJudgeDayFull(limits, 'c1')).toBe(false);
    expect(isJudgeDayFull(staffLimitsFromServer([row(judge('j1', 5, 5))]), 'c1')).toBe(true);
  });
});

describe('countEntry', () => {
  it('lines share a judge day across classes, and lines sent over the limit count last', () => {
    const limits = staffLimitsFromServer([
      row(judge('shared', 10, 9)),
      row({ class_id: 'c2', ...judge('shared', 10, 9) }),
    ]);
    const { overrides, isFull: full } = countEntry(limits, [
      { key: 'a', classId: 'c1', overLimitChosen: true },
      { key: 'b', classId: 'c2' },
    ]);
    expect(overrides).toEqual({ a: true, b: false });
    expect(full('c1')).toBe(true);
  });

  it('a full trial fills every class in it, and only that trial (MYK9-3672)', () => {
    const limits = staffLimitsFromServer([
      row({ trial_id: 't1', trial_remaining: 0 }),
      row({ class_id: 'c2', trial_id: 't2', trial_remaining: 5 }),
      row({ class_id: 'c3', trial_id: 't3', trial_remaining: null, show_remaining: 0 }),
    ]);
    const count = countEntry(limits, []);
    expect(['c1', 'c2', 'c3'].map(count.isFull)).toEqual([true, false, true]);
    expect(['c1', 'c2', 'c3'].map(count.isTrialFull)).toEqual([true, false, false]);
  });

  it('the classes of one entry share the last trial spot (MYK9-3672)', () => {
    const limits = staffLimitsFromServer([
      row({ trial_id: 't1', trial_remaining: 1 }),
      row({ class_id: 'c2', trial_id: 't1', trial_remaining: 1 }),
    ]);
    const { overrides } = countEntry(limits, [
      { key: 'a', classId: 'c1' },
      { key: 'b', classId: 'c2' },
    ]);
    expect(overrides).toEqual({ a: false, b: true });
  });
});
