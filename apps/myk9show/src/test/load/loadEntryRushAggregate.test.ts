import { describe, expect, it } from 'vitest';
import {
  achievedArrivalsPerMinute,
  aggregateRushStep,
  assertRushShardSet,
  highestPassingRushStep,
  renderRushEvidence,
  type RushStepResult,
} from './loadEntryRushAggregate';
import type { RushShardArtifact } from './loadEntryRushRun';

function shard(index: number, count: number, overrides: Partial<RushShardArtifact> = {}) {
  const base: RushShardArtifact = {
    schemaVersion: 1,
    runId: 'run-1',
    step: 50,
    shard: { index, count },
    startAtMs: 0,
    rampMs: 120_000,
    sessionsPlanned: 25,
    sessionsEnded: 25,
    startLagP95Ms: 0,
    arrivals: [
      { exhibitorNumber: index + 1, plannedAtMs: 0, startedAtMs: index * 1000 },
      { exhibitorNumber: index + 3, plannedAtMs: 0, startedAtMs: 60_000 + index * 1000 },
    ],
    timings: [
      { kind: 'page', label: 'p', ms: 500 },
      { kind: 'submit', label: 's', ms: 1000 },
      { kind: 'checkout', label: 'c', ms: 3000 },
      { kind: 'stripe', label: 'x', ms: 9000 },
    ],
    operations: [
      { kind: 'read', label: 'r', ok: true },
      { kind: 'write', label: 'w', ok: true },
    ],
    ledger: [],
  };
  return { ...base, ...overrides };
}
const twoShards = () => [shard(0, 2), shard(1, 2)];

describe('entry rush shard set', () => {
  it('accepts exactly one of every shard of one run and step', () => {
    expect(() => assertRushShardSet(twoShards())).not.toThrow();
  });

  it('refuses an empty, mixed, duplicate or incomplete set', () => {
    expect(() => assertRushShardSet([])).toThrow(/No entry-rush/);
    expect(() => assertRushShardSet([shard(0, 2), shard(1, 2, { runId: 'other' })])).toThrow(
      /different runs/
    );
    expect(() => assertRushShardSet([shard(0, 2), shard(1, 2, { step: 100 })])).toThrow(
      /different steps/
    );
    expect(() => assertRushShardSet([shard(0, 2), shard(0, 2)])).toThrow(/twice/);
    expect(() => assertRushShardSet([shard(0, 2)])).toThrow(/Missing entry-rush shards: 1/);
    expect(() => assertRushShardSet([shard(0, 2), shard(5, 2)])).toThrow(/outside/);
    expect(() => assertRushShardSet([shard(0, 2), shard(1, 3)])).toThrow(/shard count/);
  });
});

describe('entry rush aggregation', () => {
  it('passes a complete clean step and states the achieved rate', () => {
    const result = aggregateRushStep(twoShards(), [], 'Micro');
    expect(result.evaluation.pass).toBe(true);
    expect(result.sessionsPlanned).toBe(50);
    expect(achievedArrivalsPerMinute(twoShards())).toBeGreaterThan(0);
    expect(renderRushEvidence(result)).toContain('step 50 on Micro (PASS)');
  });

  it('fails on reconciliation violations and says so in the evidence', () => {
    const result = aggregateRushStep(twoShards(), ['1 × duplicate entry.'], 'Micro');
    expect(result.evaluation.pass).toBe(false);
    expect(renderRushEvidence(result)).toContain('1 × duplicate entry.');
  });

  it('fails when the shards planned a different number of exhibitors than the step', () => {
    const result = aggregateRushStep(
      [shard(0, 2, { sessionsPlanned: 10 }), shard(1, 2, { sessionsPlanned: 10 })],
      [],
      'Micro'
    );
    expect(result.evaluation.pass).toBe(false);
    expect(result.evaluation.failures.join(' ')).toMatch(/needs exactly 50/);
  });

  it('fails when a flow never ended', () => {
    const result = aggregateRushStep(
      [shard(0, 2, { sessionsEnded: 20 }), shard(1, 2)],
      [],
      'Micro'
    );
    expect(result.evaluation.pass).toBe(false);
  });

  it('fails on a slow submit', () => {
    const slow = shard(0, 2, { timings: [{ kind: 'submit', label: 's', ms: 9000 }] });
    expect(aggregateRushStep([slow, shard(1, 2)], [], 'Micro').evaluation.pass).toBe(false);
  });

  it('lists platform lines when the sampler ran', () => {
    const result = aggregateRushStep(twoShards(), [], 'Micro', ['CPU peak 91%']);
    expect(renderRushEvidence(result)).toContain('CPU peak 91%');
  });
});

describe('highest passing step', () => {
  const result = (step: RushStepResult['step'], pass: boolean): RushStepResult => ({
    ...aggregateRushStep(twoShards(), pass ? [] : ['x'], 'Micro'),
    step,
  });

  it('stops at the first failing step, so a later pass does not count', () => {
    expect(highestPassingRushStep([result(50, true), result(100, true), result(200, false)])).toBe(
      100
    );
    expect(highestPassingRushStep([result(50, false), result(100, true)])).toBeNull();
    expect(highestPassingRushStep([result(50, true), result(200, true)])).toBe(50);
    expect(highestPassingRushStep([])).toBeNull();
  });
});
