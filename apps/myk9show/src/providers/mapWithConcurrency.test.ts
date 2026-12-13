import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from './mapWithConcurrency';

describe('mapWithConcurrency', () => {
  it('never has more than the limit in flight, starts in order, keeps result order', async () => {
    let inFlight = 0;
    let peak = 0;
    const started: number[] = [];
    const results = await mapWithConcurrency([0, 1, 2, 3, 4, 5, 6], 3, async n => {
      started.push(n);
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise(resolve => setTimeout(resolve, 5 * (7 - n)));
      inFlight--;
      return n * 2;
    });
    expect(peak).toBe(3);
    expect(started).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(results).toEqual([0, 2, 4, 6, 8, 10, 12]);
  });

  it('starts the next item as soon as one finishes, even if another is slow', async () => {
    const started: number[] = [];
    let releaseSlow!: () => void;
    const slow = new Promise<void>(resolve => (releaseSlow = resolve));
    const run = mapWithConcurrency([0, 1, 2, 3], 2, async n => {
      started.push(n);
      if (n === 0) await slow;
      return n;
    });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(started).toEqual([0, 1, 2, 3]);
    releaseSlow();
    await run;
  });

  it('handles an empty list and a limit above the item count', async () => {
    expect(await mapWithConcurrency([], 3, async () => 1)).toEqual([]);
    expect(await mapWithConcurrency([1, 2], 10, async n => n)).toEqual([1, 2]);
  });
});
