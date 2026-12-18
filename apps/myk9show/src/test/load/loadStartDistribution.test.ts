import { describe, expect, it } from 'vitest';
import {
  loadStartMode,
  renderStartDistribution,
  simultaneousStartReason,
  startsSimultaneously,
  summarizeStartDistribution,
} from './loadStartDistribution';
import type { LoadSessionActivityInterval } from './loadSessionLifecycle';

const T0 = 1_785_283_200_000;

function interval(
  sequence: number,
  offsetMs: number,
  origin: LoadSessionActivityInterval['origin']
): LoadSessionActivityInterval {
  return {
    sequence,
    ringside: false,
    origin,
    startedAtMs: T0 + offsetMs,
    finishedAtMs: T0 + offsetMs + 1_000,
  };
}

// 40 browsers over 117.6 s plus 10 virtual readers at the barrier: Dec 18 run shape.
const dec18 = [
  ...Array.from({ length: 40 }, (_, index) => interval(index, index * 3_015, 'browser')),
  ...Array.from({ length: 10 }, (_, index) => interval(100 + index, 0, 'virtual')),
];

describe('start distribution', () => {
  it('reports browsers and virtual readers separately', () => {
    const summary = summarizeStartDistribution(dec18);
    expect(summary?.browser).toMatchObject({ count: 40, firstOffsetSeconds: 0 });
    expect(summary?.browser?.lastOffsetSeconds).toBeCloseTo(117.6, 1);
    expect(summary?.virtual).toMatchObject({ count: 10, lastOffsetSeconds: 0, meanGapSeconds: 0 });
    expect(summary?.unattributed).toBeUndefined();
  });

  it('calls a ramp a ramp and states the data was warm', () => {
    const text = renderStartDistribution(dec18, { configured: 50, prepared: 50 });
    expect(text).toContain('ramped (browsers started over 117.6 s, not simultaneously)');
    expect(text).toContain('Real browsers: 40 started');
    expect(text).toContain('Virtual readers');
    expect(text).toContain('every start is warm');
  });

  it('calls starts inside a few seconds simultaneous', () => {
    const text = renderStartDistribution(
      Array.from({ length: 40 }, (_, index) => interval(index, index * 20, 'browser')),
      undefined
    );
    expect(text).toContain('simultaneous');
    expect(text).toContain('preparation counts missing');
  });

  it('keeps sessions from older artifacts without a kind visible', () => {
    const summary = summarizeStartDistribution([interval(1, 0, undefined)]);
    expect(summary?.unattributed?.count).toBe(1);
  });

  it('does not claim there were no browsers when the artifact has no session kinds', () => {
    const text = renderStartDistribution([interval(1, 0, undefined)], undefined);
    expect(text).toContain('predates per-kind start records');
    expect(text).not.toContain('no browser sessions');
  });

  it('says so when nothing started', () => {
    expect(renderStartDistribution([], undefined)).toContain('missing');
  });
});

describe('start mode', () => {
  it('defaults to the historical ramp', () => {
    expect(loadStartMode({})).toBe('ramped');
    expect(startsSimultaneously({ LOAD_TEST_START_MODE: '' })).toBe(false);
  });

  it('opts in to the simultaneous scenario explicitly', () => {
    expect(startsSimultaneously({ LOAD_TEST_START_MODE: 'simultaneous' })).toBe(true);
  });

  it('refuses an unknown mode rather than silently ramping', () => {
    expect(() => loadStartMode({ LOAD_TEST_START_MODE: 'burst' })).toThrow('LOAD_TEST_START_MODE');
  });
});

describe('simultaneous start against the ramped contract', () => {
  const together = Array.from({ length: 40 }, (_, index) => interval(index, index * 50, 'browser'));

  it('names a mismatch when browsers started together under a ramped scenario', () => {
    expect(simultaneousStartReason(120_000, together)).toMatch(/simultaneous-start scenario/);
  });

  it('is silent for a real ramp, a zero-ramp scenario, or no records', () => {
    expect(simultaneousStartReason(120_000, dec18)).toBeUndefined();
    expect(simultaneousStartReason(0, together)).toBeUndefined();
    expect(simultaneousStartReason(120_000, undefined)).toBeUndefined();
  });
});
