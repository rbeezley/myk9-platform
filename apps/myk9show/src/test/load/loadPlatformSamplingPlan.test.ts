import { describe, expect, it } from 'vitest';
import {
  connectionMissTracker,
  RESOURCE_INTERVAL_MS,
  resourceRereadFits,
  STALE_REREAD_DELAY_MS,
} from './loadPlatformSamplingPlan';
import { METRICS_ATTEMPT_TIMEOUT_MS } from './loadPlatformWindow';

describe('stale re-read budget (MYK9-3258)', () => {
  it('fits a re-read after a quick stale answer', () => {
    expect(resourceRereadFits(0, 9_000)).toBe(true);
  });

  it('never lets a re-read run into the next slot', () => {
    const latest =
      RESOURCE_INTERVAL_MS - 2_000 - STALE_REREAD_DELAY_MS - METRICS_ATTEMPT_TIMEOUT_MS;
    expect(resourceRereadFits(0, latest)).toBe(true);
    expect(resourceRereadFits(0, latest + 1)).toBe(false);
    // The Dec 19 slow answer: 20.7 s into its slot, too late to wait and re-read.
    expect(resourceRereadFits(0, 20_700)).toBe(false);
  });
});

describe('connection probe misses (MYK9-3258)', () => {
  it('counts misses by kind and finds the longest unanswered stretch', () => {
    const tracker = connectionMissTracker();
    tracker.start(0);
    tracker.success(2_000);
    tracker.miss('busy', 4_000);
    tracker.miss('busy', 6_000);
    tracker.miss('timeout', 17_000);
    tracker.success(19_000);
    tracker.miss('error', 21_000);
    tracker.success(21_000);

    expect(tracker.summary()).toEqual({
      failures: [
        { kind: 'busy', count: 2 },
        { kind: 'timeout', count: 1 },
        { kind: 'error', count: 1 },
      ],
      longestGapMs: 17_000,
    });
  });

  it('ends a missed tail at the last probe outcome, not at a later stop', () => {
    const tracker = connectionMissTracker();
    tracker.start(0);
    tracker.success(2_000);
    tracker.miss('timeout', 40_000);
    // Whatever stop() does after this (slow statement or Metrics API reads) is not probe time.
    expect(tracker.summary()).toEqual({
      failures: [{ kind: 'timeout', count: 1 }],
      longestGapMs: 38_000,
    });
  });

  it('reports no gap after the last answered probe when nothing came after it', () => {
    const tracker = connectionMissTracker();
    tracker.start(0);
    tracker.success(2_000);
    expect(tracker.summary()).toEqual({ failures: [], longestGapMs: 2_000 });
  });

  it('has no gap to report before sampling started', () => {
    expect(connectionMissTracker().summary()).toEqual({ failures: [] });
  });
});
