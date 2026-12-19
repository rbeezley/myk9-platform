import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWindowBatcher, WINDOW_BATCH_MAX, WINDOW_BATCH_MS } from './windowBatcher';

describe('createWindowBatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs a lone request at once', async () => {
    const run = vi.fn(async (reqs: number[]) => reqs.map(n => n * 2));
    const batch = createWindowBatcher(run, () => false);
    expect(await batch(2)).toBe(4);
    expect(run).toHaveBeenCalledWith([2]);
  });

  it('answers requests that arrive together from one call, each by position', async () => {
    const run = vi.fn(async (reqs: number[]) => reqs.map(n => n * 2));
    const batch = createWindowBatcher(run, () => true);
    const answers = Promise.all([batch(1), batch(2), batch(3)]);
    await vi.advanceTimersByTimeAsync(WINDOW_BATCH_MS);
    expect(await answers).toEqual([2, 4, 6]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs a full batch without waiting out the window', async () => {
    const run = vi.fn(async (reqs: number[]) => reqs);
    const batch = createWindowBatcher(run, () => true);
    const answers = Array.from({ length: WINDOW_BATCH_MAX }, (_, n) => batch(n));
    await Promise.all(answers);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![0]).toHaveLength(WINDOW_BATCH_MAX);
  });

  it('fails every waiting request when the batch fails', async () => {
    const boom = new Error('read failed');
    const batch = createWindowBatcher(
      async () => {
        throw boom;
      },
      () => true
    );
    const first = batch(1).catch(error => error);
    const second = batch(2).catch(error => error);
    await vi.advanceTimersByTimeAsync(WINDOW_BATCH_MS);
    expect(await first).toBe(boom);
    expect(await second).toBe(boom);
  });
});
