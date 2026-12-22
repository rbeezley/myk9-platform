import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { RECONNECT_SYNC_JITTER_MS } from '@/features/show-live-sync/reconnectJitter';
import { createSyncPassScheduler, UNTARGETED_PASS_MIN_GAP_MS } from '../syncPassScheduler';

const GAP = UNTARGETED_PASS_MIN_GAP_MS;

describe('createSyncPassScheduler', () => {
  let run: Mock<() => void>;
  let visible: boolean;

  const make = () => createSyncPassScheduler({ run, canRun: () => visible });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    run = vi.fn<() => void>();
    visible = true;
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('spaces untargeted passes at least 15s apart', () => {
    expect(GAP).toBeGreaterThanOrEqual(15_000);
    const scheduler = make();
    scheduler.requestUntargeted();
    expect(run).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5_000);
    scheduler.requestUntargeted();
    expect(run).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(GAP - 5_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('coalesces a burst of untargeted requests into one trailing pass', () => {
    const scheduler = make();
    scheduler.requestUntargeted();
    scheduler.requestUntargeted();
    scheduler.requestUntargeted();
    scheduler.requestUntargeted();
    vi.advanceTimersByTime(GAP * 3);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('does not run an untargeted request while hidden', () => {
    visible = false;
    const scheduler = make();
    scheduler.requestUntargeted();
    vi.advanceTimersByTime(GAP * 4);
    expect(run).not.toHaveBeenCalled();
  });

  it('drops a pending pass that comes due while hidden, then catches up on visible', () => {
    const scheduler = make();
    scheduler.requestUntargeted();
    scheduler.requestUntargeted();
    expect(run).toHaveBeenCalledTimes(1);
    visible = false;
    vi.advanceTimersByTime(GAP);
    expect(run).toHaveBeenCalledTimes(1);

    visible = true;
    scheduler.requestUntargeted();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('a deferred request never starts a pass at once, but is not dropped', () => {
    const scheduler = make();
    scheduler.requestDeferred();
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(GAP - 1);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('collapses repeated deferred requests (a flapping channel) into one pass', () => {
    const scheduler = make();
    for (let i = 0; i < 5; i++) {
      scheduler.requestDeferred();
      vi.advanceTimersByTime(1_000);
    }
    vi.advanceTimersByTime(GAP * 2);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("a deferred pass also waits this device's share of the reconnect spread", () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const share = Math.floor(0.999 * RECONNECT_SYNC_JITTER_MS);
    make().requestDeferred();
    vi.advanceTimersByTime(GAP + share - 1);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('dispose cancels a pending pass', () => {
    const scheduler = make();
    scheduler.requestDeferred();
    scheduler.dispose();
    vi.advanceTimersByTime(GAP * 2);
    expect(run).not.toHaveBeenCalled();
  });
});
