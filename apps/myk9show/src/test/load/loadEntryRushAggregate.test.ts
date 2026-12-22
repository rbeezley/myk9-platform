import { describe, expect, it } from 'vitest';
import {
  achievedArrivalsPerMinute,
  aggregateRushStep,
  assertRushShardSet,
  highestPassingRushStep,
  renderRushCapacity,
  renderRushEvidence,
  rushPlatformLines,
  type RushStepResult,
} from './loadEntryRushAggregate';
import { rushLedgerFingerprint, type RushReconcileReport } from './loadEntryRushReconcile';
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
const report = (
  artifacts: readonly RushShardArtifact[],
  violations: string[] = []
): RushReconcileReport => {
  const ledger = artifacts.flatMap(artifact => artifact.ledger);
  return {
    ledgerFingerprint: rushLedgerFingerprint(ledger),
    exhibitors: ledger.length,
    violations,
  };
};
const ledgerOf = (exhibitorNumber: number) => ({
  exhibitorNumber,
  lines: [{ dogId: `d${exhibitorNumber}`, classId: 'c1' }],
  outcome: { kind: 'waitlist_only' as const },
});

const together = (lateMs: number[], ready = true) =>
  lateMs.map((late, index) =>
    shard(index, lateMs.length, {
      arrival: 'together',
      rampMs: 0,
      arrivals: Array.from({ length: 25 }, (_, n) => ({
        exhibitorNumber: n + 1,
        plannedAtMs: 1_000,
        startedAtMs: 1_000 + (n === 0 ? late : 5),
        ready: n === 0 ? ready : true,
      })),
    })
  );

describe('entry rush arriving together (MYK9-3203)', () => {
  it('passes when everyone was waiting and left within a second of the start', () => {
    const set = together([5, 40]);
    const result = aggregateRushStep(set, report(set), 'Micro', [], '### Database cost\n\n- x');
    expect(result.evaluation.failures).toEqual([]);
    expect(result).toMatchObject({
      arrival: 'together',
      together: { ready: 50, releaseSpreadMs: 40 },
    });
    const evidence = renderRushEvidence(result);
    expect(evidence).toContain('Arrived together: 50 of 50');
    expect(evidence).toContain('### Database cost');
  });

  it('fails when an exhibitor was not waiting, or a release came late', () => {
    const missing = together([5, 5], false);
    expect(aggregateRushStep(missing, report(missing), 'Micro').evaluation.failures).toEqual([
      'Only 48 of 50 exhibitors were signed in and on the show page at the start.',
    ]);
    const late = together([1_001, 5]);
    expect(aggregateRushStep(late, report(late), 'Micro').evaluation.failures[0]).toContain(
      '1001 ms after the start'
    );
  });

  it('never mixes the two arrival patterns', () => {
    expect(() => assertRushShardSet([shard(0, 2, { arrival: 'together' }), shard(1, 2)])).toThrow(
      /ramp and together/
    );
    const set = together([5, 5]);
    const first = aggregateRushStep(set, report(set), 'Micro');
    const ramp = aggregateRushStep(twoShards(), report(twoShards()), 'Micro');
    expect(() => highestPassingRushStep([first, { ...ramp, step: 100 }])).toThrow(
      /ramp and together/
    );
  });
});

describe('entry rush shard set', () => {
  it('accepts exactly one of every shard of one run and step', () => {
    expect(() => assertRushShardSet(twoShards())).not.toThrow();
    // MYK9-3244: the build each shard drove is recorded there, and a mix is refused.
    expect(() => assertRushShardSet([{ ...shard(0, 2), classBundle: true }, shard(1, 2)])).toThrow(
      /class bundle/
    );
  });

  it('refuses an empty, mixed, duplicate or incomplete set', () => {
    expect(() => assertRushShardSet([])).toThrow(/No entry-rush/);
    expect(() => assertRushShardSet([shard(0, 2), shard(1, 2, { runId: 'other' })])).toThrow(
      /different runs/
    );
    expect(() => assertRushShardSet([shard(0, 2), shard(1, 2, { step: 100 })])).toThrow(
      /different steps/
    );
    expect(() => assertRushShardSet([shard(0, 2), shard(1, 2, { startAtMs: 600_000 })])).toThrow(
      /one start time/
    );
    expect(() => assertRushShardSet([shard(0, 2), shard(1, 2, { rampMs: 1 })])).toThrow(
      /one start time/
    );
    expect(() => assertRushShardSet([shard(0, 2), shard(0, 2)])).toThrow(/twice/);
    expect(() => assertRushShardSet([shard(0, 2)])).toThrow(/Missing entry-rush shards: 1/);
    expect(() => assertRushShardSet([shard(0, 2), shard(5, 2)])).toThrow(/outside/);
    expect(() => assertRushShardSet([shard(0, 2), shard(1, 3)])).toThrow(/shard count/);
  });
});

describe('entry rush aggregation', () => {
  it('passes a complete clean step and states the achieved rate', () => {
    const result = aggregateRushStep(twoShards(), report(twoShards()), 'Micro');
    expect(result.evaluation.pass).toBe(true);
    expect(result.sessionsPlanned).toBe(50);
    expect(achievedArrivalsPerMinute(twoShards())).toBeGreaterThan(0);
    expect(renderRushEvidence(result)).toContain('step 50 on Micro (PASS)');
    const bundled = twoShards().map(artifact => ({ ...artifact, classBundle: true }));
    expect(aggregateRushStep(bundled, report(bundled), 'Micro').classBundle).toBe(true);
  });

  it('fails on reconciliation violations and says so in the evidence', () => {
    const result = aggregateRushStep(
      twoShards(),
      report(twoShards(), ['1 × duplicate entry.']),
      'Micro'
    );
    expect(result.evaluation.pass).toBe(false);
    expect(renderRushEvidence(result)).toContain('1 × duplicate entry.');
  });

  it('fails when the shards planned a different number of exhibitors than the step', () => {
    const short = [shard(0, 2, { sessionsPlanned: 10 }), shard(1, 2, { sessionsPlanned: 10 })];
    const result = aggregateRushStep(short, report(short), 'Micro');
    expect(result.evaluation.pass).toBe(false);
    expect(result.evaluation.failures.join(' ')).toMatch(/needs exactly 50/);
  });

  it('fails when a flow never ended', () => {
    const lost = [shard(0, 2, { sessionsEnded: 20 }), shard(1, 2)];
    const result = aggregateRushStep(lost, report(lost), 'Micro');
    expect(result.evaluation.pass).toBe(false);
  });

  it('fails on a slow submit', () => {
    const slow = shard(0, 2, { timings: [{ kind: 'submit', label: 's', ms: 9000 }] });
    const slowSet = [slow, shard(1, 2)];
    expect(aggregateRushStep(slowSet, report(slowSet), 'Micro').evaluation.pass).toBe(false);
  });

  it('lists platform lines when the sampler ran', () => {
    const result = aggregateRushStep(twoShards(), report(twoShards()), 'Micro', ['CPU peak 91%']);
    expect(renderRushEvidence(result)).toContain('CPU peak 91%');
  });
});

describe('entry rush reconciliation binding', () => {
  it('refuses a report made from other ledgers (another step, run or partial set)', () => {
    const mine = [shard(0, 2, { ledger: [ledgerOf(1)] }), shard(1, 2, { ledger: [ledgerOf(2)] })];
    const other = [shard(0, 2, { ledger: [ledgerOf(3)] }), shard(1, 2, { ledger: [ledgerOf(4)] })];
    expect(() => aggregateRushStep(mine, report(other), 'Micro')).toThrow(/not made from these/);
    expect(() => aggregateRushStep(mine, report([mine[0]]), 'Micro')).toThrow(
      /not made from these/
    );
    expect(aggregateRushStep(mine, report(mine), 'Micro').evaluation.pass).toBe(true);
  });

  it('fingerprints ledgers independent of shard order but not of content', () => {
    const a = ledgerOf(1);
    const b = ledgerOf(2);
    expect(rushLedgerFingerprint([a, b])).toBe(rushLedgerFingerprint([b, a]));
    expect(rushLedgerFingerprint([a, b])).not.toBe(
      rushLedgerFingerprint([a, { ...b, outcome: { kind: 'failed', stage: 'submit' } }])
    );
  });
});

describe('highest passing step', () => {
  const result = (
    step: RushStepResult['step'],
    pass: boolean,
    computeTier = 'Micro'
  ): RushStepResult => ({
    ...aggregateRushStep(twoShards(), report(twoShards(), pass ? [] : ['x']), computeTier),
    step,
  });

  it('refuses results from more than one compute tier', () => {
    expect(() => highestPassingRushStep([result(50, true), result(100, true, 'Large')])).toThrow(
      /one compute tier/
    );
  });

  it('refuses results that mix class bundle builds, and states the build (MYK9-3244)', () => {
    const on = { ...result(100, true), classBundle: true };
    expect(() => highestPassingRushStep([result(50, true), on])).toThrow(/class bundle/);
    expect(renderRushEvidence(on)).toContain('App build: class bundle on.');
    expect(renderRushEvidence(result(50, true))).toContain('App build: class bundle off.');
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

describe('entry rush capacity and telemetry reports', () => {
  const passed = (step: RushStepResult['step'], pass = true): RushStepResult => ({
    ...aggregateRushStep(twoShards(), report(twoShards(), pass ? [] : ['x']), 'Micro'),
    step,
  });

  it('refuses two results for one step instead of letting input order decide', () => {
    expect(() => highestPassingRushStep([passed(50, false), passed(50, true)])).toThrow(
      /same step/
    );
    expect(() => highestPassingRushStep([passed(50, true), passed(50, false)])).toThrow(
      /same step/
    );
  });

  it('lists every step with its own result and states only the proven capacity', () => {
    const text = renderRushCapacity([passed(100), passed(50), passed(200, false)]);
    expect(text).toContain('capacity on Micro');
    expect(text).toContain('Highest step proven: 100 exhibitors');
    expect(text).toContain('| 50 | pass |');
    expect(text).toContain('| 200 | FAIL |');
    expect(text).toContain('| 300 | not run |');
  });

  it('proves nothing above a failed or missing baseline, whichever it is', () => {
    const failedBaseline = renderRushCapacity([passed(50, false), passed(100)]);
    expect(failedBaseline).toContain('Highest step proven: none');
    expect(failedBaseline).toContain('| 50 | FAIL |');
    expect(failedBaseline).toContain('| 100 | pass |');
    const missingBaseline = renderRushCapacity([passed(100), passed(200)]);
    expect(missingBaseline).toContain('Highest step proven: none');
    expect(missingBaseline).toContain('| 50 | not run |');
    const gap = renderRushCapacity([passed(50), passed(200)]);
    expect(gap).toContain('Highest step proven: 50 exhibitors');
    expect(gap).toContain('| 100 | not run |');
  });

  it('renders the slowest statements and marks missing measurements', () => {
    const lines = rushPlatformLines({
      peakCpuPercent: 91,
      peakIoPercent: Number.NaN,
      peakConnections: 40,
      statementDeltas: [
        { queryId: 'a', calls: 1, rows: 1, totalExecTimeMs: 10, meanExecTimeMs: 10 },
        { queryId: 'b', calls: 2, rows: 2, totalExecTimeMs: 900, meanExecTimeMs: 450 },
      ],
    } as never);
    expect(lines[0]).toBe('Peak CPU 91%');
    expect(lines[1]).toBe('CPU headroom 9% at the peak (goal: at least 20% on Micro at 50)');
    expect(lines[2]).toBe('Peak IO not sampled');
    expect(lines[4]).toContain('Statement b');
    const partial = rushPlatformLines({
      peakCpuPercent: 50,
      peakIoPercent: 5,
      peakConnections: Number.NaN,
      observedPeakConnections: 88,
      statementDeltas: [],
    } as never);
    expect(partial[3]).toBe('Peak connections observed 88 (some probes missed)');
    expect(rushPlatformLines(undefined)).toEqual([
      'Database telemetry unavailable: the sampler artifact was missing or did not match this run.',
    ]);
  });
});
