import { describe, expect, it } from 'vitest';
import { dayTrialNumberText, fallbackTrialName, nextDisplayOrder } from '../newTrialNumbering';

describe('MYK9-2824 newTrialNumbering', () => {
  it('numbers an added trial after the existing ones', () => {
    expect(nextDisplayOrder(['1'])).toBe(2);
    expect(nextDisplayOrder(['1', 3, null, 'x'])).toBe(4);
    expect(nextDisplayOrder([])).toBe(1);
  });

  it('numbers a trial by its place that day', () => {
    expect(dayTrialNumberText(0)).toBe('1');
    expect(dayTrialNumberText(1)).toBe('2');
  });

  it('never repeats an existing trial name', () => {
    expect(fallbackTrialName(1, new Set(['Trial 1']))).toBe('Trial 2');
    expect(fallbackTrialName(2, new Set())).toBe('Trial 2');
  });
});
