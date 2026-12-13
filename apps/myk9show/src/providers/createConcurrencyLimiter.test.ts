import { describe, expect, it } from 'vitest';
import { createConcurrencyLimiter } from './createConcurrencyLimiter';

describe('createConcurrencyLimiter', () => {
  it('never has more than the limit in flight and starts tasks in queue order', async () => {
    const limiter = createConcurrencyLimiter(3);
    let inFlight = 0;
    let peak = 0;
    const started: number[] = [];
    const results = await Promise.all(
      [0, 1, 2, 3, 4, 5, 6].map(n =>
        limiter.run(async () => {
          started.push(n);
          inFlight++;
          peak = Math.max(peak, inFlight);
          await new Promise(resolve => setTimeout(resolve, 5 * (7 - n)));
          inFlight--;
          return n * 2;
        })
      )
    );
    expect(peak).toBe(3);
    expect(started).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(results).toEqual([0, 2, 4, 6, 8, 10, 12]);
  });

  it('shares the cap between separate callers of one limiter', async () => {
    const limiter = createConcurrencyLimiter(2);
    const started: string[] = [];
    let releaseFirst!: () => void;
    const gate = new Promise<void>(resolve => (releaseFirst = resolve));
    const a = limiter.run(async () => {
      started.push('a');
      await gate;
    });
    const b = limiter.run(async () => {
      started.push('b');
      await gate;
    });
    const c = limiter.run(async () => {
      started.push('c');
    });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(started).toEqual(['a', 'b']);
    releaseFirst();
    await Promise.all([a, b, c]);
    expect(started).toEqual(['a', 'b', 'c']);
  });

  it('does not let a new caller jump the queue between a release and the waiter resuming', async () => {
    const limiter = createConcurrencyLimiter(1);
    const order: string[] = [];
    let c: Promise<void> | undefined;
    const a = limiter.run(async () => {
      order.push('a');
      // The newcomer arrives in the microtask right after a's task returns, i.e. while a's slot
      // is being released and before the queued b has resumed.
      queueMicrotask(() =>
        queueMicrotask(() => (c = limiter.run(async () => void order.push('c'))))
      );
    });
    const b = limiter.run(async () => {
      order.push('b');
      await new Promise(resolve => setTimeout(resolve, 5));
    });
    await Promise.all([a, b]);
    await c;
    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('keeps advancing after a task throws', async () => {
    const limiter = createConcurrencyLimiter(1);
    const failing = limiter.run(async () => {
      throw new Error('boom');
    });
    const after = limiter.run(async () => 'ok');
    await expect(failing).rejects.toThrow('boom');
    await expect(after).resolves.toBe('ok');
  });
});
