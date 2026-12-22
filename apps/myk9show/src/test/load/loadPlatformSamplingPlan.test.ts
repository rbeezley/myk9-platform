import { describe, expect, it } from 'vitest';
import { connectionMissTracker, measuredSlots, scrapeSeconds } from './loadPlatformSamplingPlan';

const cpu = (idle: number) => ({ cpuSecondsByMode: new Map([['idle', idle]]), cpuCount: 2 });
const minute = (index: number) => ({
  fromMs: index * 60_000,
  toMs: (index + 1) * 60_000,
  seconds: 60,
});

describe('time between two scrapes (MYK9-3353)', () => {
  it("uses the instance's own CPU clock, shared across processors", () => {
    expect(scrapeSeconds(cpu(100), cpu(220), 45)).toBe(60);
  });

  it('falls back to the read times when the CPU clock cannot be right', () => {
    expect(scrapeSeconds(cpu(100), cpu(5_000), 60)).toBe(60);
    expect(scrapeSeconds(cpu(100), cpu(90), 60)).toBe(60);
  });
});

describe('measured share of the load window (MYK9-3353)', () => {
  it('counts one-minute slots, rounded down', () => {
    expect(measuredSlots([minute(0), minute(1)], 0, 180_000)).toEqual({
      attempts: 3,
      succeeded: 2,
      longestGapMs: 60_000,
    });
  });

  it('does not count an interval too long to show a peak', () => {
    const long = { fromMs: 60_000, toMs: 360_000, seconds: 300 };
    expect(measuredSlots([minute(0), long], 0, 360_000)).toMatchObject({
      attempts: 6,
      succeeded: 1,
      longestGapMs: 300_000,
    });
  });

  it('has no window when load never started', () => {
    expect(measuredSlots([], undefined, 60_000)).toEqual({ attempts: 0, succeeded: 0 });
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
