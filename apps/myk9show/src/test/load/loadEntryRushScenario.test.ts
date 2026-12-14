import { describe, expect, it } from 'vitest';
import { RUSH_STEPS, planRushExhibitor, rushClassId } from './loadEntryRush';
import {
  RUSH_RAMP_MS,
  RUSH_TARGETS,
  evaluateRushStep,
  percentile,
  planRushShard,
  rushArrivalOffsetMs,
  rushClassNumbersForDog,
  rushLinesFor,
  type RushStepObservation,
} from './loadEntryRushScenario';

describe('entry-rush class plan', () => {
  it('gives every dog one limited and one open class', () => {
    for (let number = 1; number <= 400; number += 1) {
      for (const dogIndex of [1, 2, 3]) {
        const [limited, open] = rushClassNumbersForDog(number, dogIndex);
        expect([1, 2]).toContain(limited);
        expect([3, 4]).toContain(open);
      }
    }
  });

  it('spreads the demand evenly over both limited classes', () => {
    const counts = new Map<number, number>();
    for (let number = 1; number <= 400; number += 1) {
      planRushExhibitor(number).dogs.forEach((_, index) => {
        const [limited] = rushClassNumbersForDog(number, index + 1);
        counts.set(limited, (counts.get(limited) ?? 0) + 1);
      });
    }
    const [a, b] = [counts.get(1)!, counts.get(2)!];
    expect(Math.abs(a - b)).toBeLessThanOrEqual(2);
    // Far past 40 at the top step, so the waitlist path always runs.
    expect(Math.min(a, b)).toBeGreaterThan(300);
  });

  it('plans one line per dog and class, with no repeats', () => {
    const plan = planRushExhibitor(8); // three dogs
    const lines = rushLinesFor(plan);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toEqual({
      dogId: plan.dogs[0].id,
      classId: rushClassId(rushClassNumbersForDog(8, 1)[0]),
      limited: true,
    });
    expect(new Set(lines.map(l => `${l.dogId}|${l.classId}`)).size).toBe(6);
  });
});

describe('entry-rush arrivals and shards', () => {
  it('spreads arrivals evenly across each step ramp', () => {
    for (const step of RUSH_STEPS) {
      expect(rushArrivalOffsetMs(1, step)).toBe(0);
      const last = rushArrivalOffsetMs(step, step);
      expect(last).toBeLessThan(RUSH_RAMP_MS[step]);
      expect(last).toBeGreaterThan(RUSH_RAMP_MS[step] * 0.95);
    }
  });

  it('rejects a step the issue did not ask for and an exhibitor outside it', () => {
    expect(() => rushArrivalOffsetMs(1, 75 as never)).toThrow(RangeError);
    expect(() => rushArrivalOffsetMs(51, 50)).toThrow(RangeError);
  });

  it('covers every exhibitor exactly once across 16 shards', () => {
    const seen: number[] = [];
    for (let index = 0; index < 16; index += 1) {
      seen.push(...planRushShard(400, { index, count: 16 }).map(p => p.exhibitor.number));
    }
    expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: 400 }, (_, i) => i + 1));
  });

  it('gives each shard arrivals across the whole ramp, not one slice', () => {
    const shard = planRushShard(400, { index: 3, count: 16 });
    expect(shard[0].arrivalOffsetMs).toBeLessThan(RUSH_RAMP_MS[400] * 0.05);
    expect(shard.at(-1)!.arrivalOffsetMs).toBeGreaterThan(RUSH_RAMP_MS[400] * 0.9);
  });

  it('refuses an out-of-range shard', () => {
    expect(() => planRushShard(50, { index: 2, count: 2 })).toThrow(RangeError);
  });
});

function observation(overrides: Partial<RushStepObservation> = {}): RushStepObservation {
  return {
    step: 50,
    timings: [
      { kind: 'page', label: 'show-page', ms: 900 },
      { kind: 'submit', label: 'submit', ms: 2_000 },
      { kind: 'checkout', label: 'checkout', ms: 5_000 },
      { kind: 'stripe', label: 'stripe-page', ms: 30_000 },
    ],
    operations: [
      { kind: 'read', label: 'show-page', ok: true },
      { kind: 'write', label: 'submit', ok: true },
    ],
    sessionsPlanned: 50,
    sessionsEnded: 50,
    achievedArrivalsPerMinute: 25,
    reconciliationViolations: [],
    ...overrides,
  };
}

describe('entry-rush step evaluation', () => {
  it('passes inside every target and ignores Stripe page time', () => {
    const result = evaluateRushStep(observation());
    expect(result).toMatchObject({ pass: true, failures: [] });
    expect(result.p95.stripe).toBe(30_000);
  });

  it('uses the issue targets', () => {
    expect(RUSH_TARGETS).toEqual({
      pageP95Ms: 2_000,
      submitP95Ms: 4_000,
      checkoutP95Ms: 8_000,
      readErrorRateMax: 0.01,
      writeErrorRateMax: 0.005,
    });
  });

  it('fails a slow checkout and a write error rate over half a percent', () => {
    const writes = Array.from({ length: 199 }, () => ({
      kind: 'write' as const,
      label: 'submit',
      ok: true,
    }));
    const result = evaluateRushStep(
      observation({
        timings: [...observation().timings, { kind: 'checkout', label: 'checkout', ms: 9_000 }],
        operations: [
          { kind: 'read', label: 'x', ok: true },
          ...writes,
          { kind: 'write', label: 'payment', ok: false },
          { kind: 'write', label: 'payment', ok: false },
        ],
      })
    );
    expect(result.pass).toBe(false);
    expect(result.failures.join('\n')).toMatch(/checkout p95 9000 ms is not under 8000 ms/);
    expect(result.failures.join('\n')).toMatch(/Write error rate 1\.00%/);
  });

  it('fails a value exactly at its target: every target reads "under"', () => {
    const atLimit = evaluateRushStep(
      observation({
        timings: [
          { kind: 'page', label: 'show-page', ms: 2_000 },
          { kind: 'submit', label: 'submit', ms: 100 },
          { kind: 'checkout', label: 'checkout', ms: 100 },
        ],
      })
    );
    expect(atLimit.failures.join('\n')).toMatch(/page p95 2000 ms is not under 2000 ms/);
  });

  it('never passes a step with no samples or with lost flows', () => {
    const empty = evaluateRushStep(observation({ timings: [], operations: [] }));
    expect(empty.pass).toBe(false);
    expect(empty.failures).toEqual(
      expect.arrayContaining([
        'No page timings were recorded.',
        'No checkout timings were recorded.',
        'No write operations were recorded.',
      ])
    );
    const lost = evaluateRushStep(observation({ sessionsEnded: 48 }));
    expect(lost.failures).toContain('2 of 50 exhibitor flows never ended.');
  });

  it('fails on any reconciliation violation', () => {
    const result = evaluateRushStep(
      observation({ reconciliationViolations: ['1 × a limited class holds more entries'] })
    );
    expect(result.pass).toBe(false);
  });

  it('computes nearest-rank percentiles', () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([5], 95)).toBe(5);
    expect(
      percentile(
        Array.from({ length: 100 }, (_, i) => i + 1),
        95
      )
    ).toBe(95);
  });
});
