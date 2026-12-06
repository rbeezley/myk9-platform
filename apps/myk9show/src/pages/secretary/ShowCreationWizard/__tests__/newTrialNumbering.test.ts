import { describe, expect, it } from 'vitest';
import { dayTrialNumbers, fallbackTrialName, nextDisplayOrder } from '../newTrialNumbering';

describe('MYK9-2824 newTrialNumbering', () => {
  it('numbers an added trial after the existing ones', () => {
    expect(nextDisplayOrder(['1'])).toBe(2);
    expect(nextDisplayOrder(['1', 3, null, 'x'])).toBe(4);
    expect(nextDisplayOrder([])).toBe(1);
  });

  it('numbers new trials in start-time order, not list order', () => {
    expect(
      dayTrialNumbers(
        [
          { date: '2026-12-13', startMinutes: 540 },
          { date: '2026-12-13', startMinutes: 420 },
          { date: '2026-12-14', startMinutes: 540 },
        ],
        new Map()
      )
    ).toEqual(['2', '1', '1']);
  });

  it('counts on from the highest number the day already holds', () => {
    expect(
      dayTrialNumbers([{ date: '2026-12-13', startMinutes: 420 }], new Map([['2026-12-13', [2]]]))
    ).toEqual(['3']);
  });

  it('never repeats an existing trial name', () => {
    expect(fallbackTrialName(1, new Set(['Trial 1']))).toBe('Trial 2');
    expect(fallbackTrialName(2, new Set())).toBe('Trial 2');
  });
});
