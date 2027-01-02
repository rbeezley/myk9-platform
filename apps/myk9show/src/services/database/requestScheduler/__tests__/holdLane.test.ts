import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequestScheduler } from '../requestScheduler';
import { createRequestStats } from '../requestStats';

const make = () =>
  createRequestScheduler({ limits: { screen: 1, background: 1 }, stats: createRequestStats() });

describe('holdLane (MYK9-3883)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the held lane waiting until released, and leaves the other lane alone', async () => {
    vi.useFakeTimers();
    const scheduler = make();
    const release = scheduler.holdLane('background', 6_000);
    const held = vi.fn(async () => undefined);
    const other = vi.fn(async () => undefined);
    void scheduler.run('background', held);
    void scheduler.run('screen', other);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(other).toHaveBeenCalled();
    expect(held).not.toHaveBeenCalled();
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it('ends by itself when nobody releases it', async () => {
    vi.useFakeTimers();
    const scheduler = make();
    scheduler.holdLane('background', 6_000);
    const held = vi.fn(async () => undefined);
    void scheduler.run('background', held);
    await vi.advanceTimersByTimeAsync(5_999);
    expect(held).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it('a release does not lift an overload pause or a second hold', async () => {
    vi.useFakeTimers();
    const scheduler = make();
    const first = scheduler.holdLane('background', 1_000);
    const second = scheduler.holdLane('background', 2_000);
    scheduler.pauseLane('background', 4_000);
    const held = vi.fn(async () => undefined);
    void scheduler.run('background', held);
    first();
    second();
    second();
    await vi.advanceTimersByTimeAsync(3_900);
    expect(held).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(held).toHaveBeenCalledTimes(1);
  });

  it('releasing one hold leaves the other one holding', async () => {
    vi.useFakeTimers();
    const scheduler = make();
    const first = scheduler.holdLane('background', 5_000);
    const second = scheduler.holdLane('background', 5_000);
    const held = vi.fn(async () => undefined);
    void scheduler.run('background', held);
    first();
    await vi.advanceTimersByTimeAsync(100);
    expect(held).not.toHaveBeenCalled();
    second();
    await vi.advanceTimersByTimeAsync(0);
    expect(held).toHaveBeenCalledTimes(1);
  });
});
