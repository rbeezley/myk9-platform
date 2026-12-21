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
    tracker.miss('busy');
    tracker.miss('busy');
    tracker.miss('timeout');
    tracker.success(19_000);
    tracker.miss('error');
    tracker.success(21_000);

    expect(tracker.summary(23_000)).toEqual({
      failures: [
        { kind: 'busy', count: 2 },
        { kind: 'timeout', count: 1 },
        { kind: 'error', count: 1 },
      ],
      longestGapMs: 17_000,
    });
  });

  it('counts a silent tail up to stop as a gap', () => {
    const tracker = connectionMissTracker();
    tracker.start(0);
    tracker.success(2_000);
    expect(tracker.summary(40_000)).toEqual({ failures: [], longestGapMs: 38_000 });
  });

  it('has no gap to report before sampling started', () => {
    expect(connectionMissTracker().summary(10)).toEqual({ failures: [] });
  });
});
