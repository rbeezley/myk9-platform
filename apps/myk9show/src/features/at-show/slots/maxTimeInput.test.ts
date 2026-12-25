import { describe, it, expect } from 'vitest';
import { quickPickTimes } from './maxTimeInput';

describe('quickPickTimes (MYK9-1101)', () => {
  it('steps every 30 seconds across the range, from the first step at or above the minimum', () => {
    expect(quickPickTimes(60, 180)).toEqual([60, 90, 120, 150, 180]);
    expect(quickPickTimes(75, 150)).toEqual([90, 120, 150]);
    expect(quickPickTimes(180, 300)).toHaveLength(5);
  });
});
