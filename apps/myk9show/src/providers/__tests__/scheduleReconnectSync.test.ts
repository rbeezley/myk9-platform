import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { RECONNECT_SYNC_JITTER_MS } from '@/features/show-live-sync/reconnectJitter';
import { scheduleReconnectSync } from '../scheduleReconnectSync';

describe('scheduleReconnectSync (MYK9-3340)', () => {
  const share = RECONNECT_SYNC_JITTER_MS / 2;
  let run: Mock<() => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    run = vi.fn<() => void>();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uploads a held queue at once, and only once', async () => {
    scheduleReconnectSync(run, async () => 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RECONNECT_SYNC_JITTER_MS);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("waits this device's share when nothing is queued", async () => {
    scheduleReconnectSync(run, async () => 0);
    await vi.advanceTimersByTimeAsync(share - 1);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs at once when the queue cannot be read', async () => {
    scheduleReconnectSync(run, async () => {
      throw new Error('IndexedDB closed');
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('still runs when the queue read never settles', async () => {
    scheduleReconnectSync(run, () => new Promise<number>(() => {}));
    await vi.advanceTimersByTimeAsync(share);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('cancelled (offline again) it never runs, even once the queue answers', async () => {
    const cancel = scheduleReconnectSync(run, async () => 3);
    cancel();
    await vi.advanceTimersByTimeAsync(RECONNECT_SYNC_JITTER_MS);
    expect(run).not.toHaveBeenCalled();
  });
});
