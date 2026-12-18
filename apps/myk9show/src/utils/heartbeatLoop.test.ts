import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startHeartbeatLoop } from './heartbeatLoop';

const OPTIONS = { baseMs: 30_000, maxMs: 120_000, staleAfterMs: 60_000 };

describe('startHeartbeatLoop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs at the base interval while healthy', async () => {
    const run = vi.fn().mockResolvedValue(true);
    startHeartbeatLoop({ ...OPTIONS, run });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('retries at the jittered deadline itself, not on a fixed tick', async () => {
    const run = vi.fn().mockResolvedValue(false);
    startHeartbeatLoop({ ...OPTIONS, run, random: () => 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    // First failure: 60 s x 0.8 = 48 s.
    await vi.advanceTimersByTimeAsync(47_999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    // Second failure: 120 s x 0.8 = 96 s.
    await vi.advanceTimersByTimeAsync(95_999);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('never waits longer than maxMs between starts, even with no jitter reduction', async () => {
    const run = vi.fn().mockResolvedValue(false);
    startHeartbeatLoop({ ...OPTIONS, run, random: () => 1 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(120_000);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).toHaveBeenCalledTimes(4);
  });

  it('resets the backoff after a success', async () => {
    const run = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    startHeartbeatLoop({ ...OPTIONS, run, random: () => 1 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('leaves the backoff alone when nothing was attempted', async () => {
    const run = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(null);
    startHeartbeatLoop({ ...OPTIONS, run, random: () => 1 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    // Still backed off (second failure level) after a skipped run.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('abandons a hung run after staleAfterMs and treats it as a failure', async () => {
    const run = vi.fn().mockReturnValue(new Promise(() => {}));
    startHeartbeatLoop({ ...OPTIONS, run, random: () => 1 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(run).toHaveBeenCalledTimes(1);
    // Abandoned at 60 s, then a 60 s failure wait (measured from the start, so already spent).
    await vi.advanceTimersByTimeAsync(2);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('ignores the late answer of an abandoned run', async () => {
    let resolveFirst: (value: boolean) => void = () => {};
    const run = vi
      .fn()
      .mockReturnValueOnce(new Promise<boolean>(resolve => (resolveFirst = resolve)))
      .mockResolvedValue(true);
    startHeartbeatLoop({ ...OPTIONS, run, random: () => 1 });
    await vi.advanceTimersByTimeAsync(60_002);
    expect(run).toHaveBeenCalledTimes(2);
    resolveFirst(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('kick never stacks on a pending run, honours backoff, and can bypass it', async () => {
    const run = vi.fn().mockResolvedValue(false);
    const loop = startHeartbeatLoop({ ...OPTIONS, run, random: () => 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    loop.kick();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    loop.kick({ ignoreBackoff: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('kick starts a run at once while healthy', async () => {
    const run = vi.fn().mockResolvedValue(true);
    const loop = startHeartbeatLoop({ ...OPTIONS, run });
    await vi.advanceTimersByTimeAsync(0);
    loop.kick();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('stops for good', async () => {
    const run = vi.fn().mockResolvedValue(true);
    const loop = startHeartbeatLoop({ ...OPTIONS, run });
    await vi.advanceTimersByTimeAsync(0);
    loop.stop();
    loop.kick({ ignoreBackoff: true });
    await vi.advanceTimersByTimeAsync(300_000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
