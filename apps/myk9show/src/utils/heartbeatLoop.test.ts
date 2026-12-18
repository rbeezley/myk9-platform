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

  it('keeps the retry deadline when nothing was attempted, and never extends it', async () => {
    const run = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(null);
    startHeartbeatLoop({ ...OPTIONS, run, random: () => 1 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_001);
    expect(run).toHaveBeenCalledTimes(2);
    // The deadline (60 s) already passed, so the next check is one normal wait later, not a
    // whole new backoff window.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledTimes(3);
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

  it('counts a late answer from an abandoned run only once, and not after the retry started', async () => {
    let resolveFirst: (value: boolean) => void = () => {};
    const run = vi
      .fn()
      .mockReturnValueOnce(new Promise<boolean>(resolve => (resolveFirst = resolve)))
      .mockResolvedValue(false);
    startHeartbeatLoop({ ...OPTIONS, run, random: () => 1 });
    await vi.advanceTimersByTimeAsync(60_000);
    // Abandoned at 60 s (failure 1), retry due at 60 s: it starts, fails (failure 2, wait 120 s).
    await vi.advanceTimersByTimeAsync(2);
    expect(run).toHaveBeenCalledTimes(2);
    // The abandoned run answers late with a success: ignored, so the backoff stays.
    resolveFirst(true);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('does not count a late failure of an abandoned run a second time', async () => {
    let rejectFirst: () => void = () => {};
    const run = vi
      .fn()
      .mockReturnValueOnce(
        new Promise<boolean>((_, reject) => {
          rejectFirst = () => reject(new Error('late'));
        })
      )
      .mockResolvedValue(true);
    // Abandoned at 60 s (failure 1): retry at 120 s. A second count would push it to 240 s.
    startHeartbeatLoop({
      run,
      baseMs: 60_000,
      maxMs: 240_000,
      staleAfterMs: 60_000,
      random: () => 1,
    });
    await vi.advanceTimersByTimeAsync(90_000);
    rejectFirst();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('keeps a retry deadline that passed while the tab was hidden', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(null)
      .mockResolvedValue(true);
    const loop = startHeartbeatLoop({ ...OPTIONS, run, random: () => 1 });
    await vi.advanceTimersByTimeAsync(0);
    // Failure at 0 s: retry at 60 s, where the hidden tab skips (null).
    await vi.advanceTimersByTimeAsync(60_001);
    expect(run).toHaveBeenCalledTimes(2);
    // Back in the foreground well after the deadline: runs at once, no new backoff window.
    await vi.advanceTimersByTimeAsync(5_000);
    loop.kick();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(3);
  });
});
