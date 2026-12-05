/**
 * MYK9-2773: the Undo toast's own clock. Ticks are driven by hand with a hand-set
 * `performance.now()`, so a suspended page (no ticks for a while) can be played exactly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  UNDO_CLOCK_TICK_MS,
  startUndoToastClock,
  stopAllUndoToastClocksForTests,
} from './undoToastClock';

let now = 0;
let tick: (() => void) | null = null;

beforeEach(() => {
  now = 1_000;
  tick = null;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void) => {
    tick = fn;
    return 1;
  }) as never);
  vi.spyOn(globalThis, 'clearInterval').mockImplementation(() => {});
});

afterEach(() => {
  // While `clearInterval` is still the mock: a clock stopped after the restore would clear a real timer.
  stopAllUndoToastClocksForTests();
  vi.restoreAllMocks();
});

/** Regular ticks, as an awake page gets them. */
function runFor(ms: number) {
  for (let left = ms; left > 0; left -= UNDO_CLOCK_TICK_MS) {
    now += UNDO_CLOCK_TICK_MS;
    tick?.();
  }
}

describe('stopAllUndoToastClocksForTests (MYK9-2807)', () => {
  it('stops every running clock, so none expires into a later test file', () => {
    const onExpire = vi.fn();
    startUndoToastClock({ toastClass: 'no-such-toast', windowMs: 8000, onExpire });
    startUndoToastClock({ toastClass: 'no-such-toast-2', windowMs: 8000, onExpire });

    expect(stopAllUndoToastClocksForTests()).toBe(2);
    expect(stopAllUndoToastClocksForTests()).toBe(0);
    runFor(9000);

    expect(onExpire).not.toHaveBeenCalled();
  });
});

describe('startUndoToastClock', () => {
  it('expires once the window has passed on an awake page', () => {
    const onExpire = vi.fn();
    startUndoToastClock({ toastClass: 'no-such-toast', windowMs: 8000, onExpire });
    runFor(8000 - UNDO_CLOCK_TICK_MS);
    expect(onExpire).not.toHaveBeenCalled();
    runFor(UNDO_CLOCK_TICK_MS);
    expect(onExpire).toHaveBeenCalledTimes(1);
    runFor(8000);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('does not spend the window while the page was suspended', () => {
    const onExpire = vi.fn();
    startUndoToastClock({ toastClass: 'no-such-toast', windowMs: 8000, onExpire });
    runFor(2000);
    // The device locks for 30 seconds: no ticks at all, then one on return.
    now += 30_000;
    tick?.();
    expect(onExpire).not.toHaveBeenCalled();
    // She gets the rest of her window, less at most two ticks for the gap.
    runFor(6000 - UNDO_CLOCK_TICK_MS * 3);
    expect(onExpire).not.toHaveBeenCalled();
    runFor(UNDO_CLOCK_TICK_MS);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('never expires once stopped', () => {
    const onExpire = vi.fn();
    const stop = startUndoToastClock({ toastClass: 'no-such-toast', windowMs: 8000, onExpire });
    stop();
    runFor(20_000);
    expect(onExpire).not.toHaveBeenCalled();
  });
});
