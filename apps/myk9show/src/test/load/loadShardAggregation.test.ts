import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateLoadResult, type LoadObservation } from './loadEvaluation';
import { buildLoadEvidence, renderLoadEvidenceMarkdown } from './loadEvidence';
import type { LoadMetricSamples } from './loadMetrics';
import type { LoadPlatformArtifact } from './loadPlatformArtifact';
import {
  aggregateLoadShardArtifacts,
  assertShardArtifactCount,
  writeLoadShardFailureArtifact,
  type LoadShardArtifact,
  shardWindowDivergence,
} from './loadShardAggregation';
import {
  G9_NORMAL_SCENARIO,
  scenarioRingsideSessionCount,
  scenarioSessionCount,
} from './loadScenario';
import { describeWriteSeries, WriteSeries } from './loadWriteSeries';
import { calculatePeakActiveWorkflows } from './loadSessionLifecycle';
import { DISTRIBUTED_G9_SHARD_COUNT } from './loadShard';

const target = {
  mode: 'e2e' as const,
  projectRef: 'sojmvhhwsjxmfistvzbe',
  computeTier: 'Micro',
  gateEligible: true,
};

// Derived from the shard count rather than hardcoded, so changing the topology
// (8 -> 16 on 2026-08-26) does not silently invalidate every fixture here.
// Mirrors selectShardAssignments: shard i owns the sequences where
// sequence % count === i, and the first RINGSIDE_SESSIONS of them are ringside.
const TOTAL_SESSIONS = scenarioSessionCount(G9_NORMAL_SCENARIO);
const RINGSIDE_SESSIONS = scenarioRingsideSessionCount(G9_NORMAL_SCENARIO);
const PER_SHARD_REQUESTS = 9_000;
const PER_SHARD_EXPECTED_SCORES = 110;
// The busiest single shard -- the cross-shard peak, not the whole-workload sum.
/**
 * Aggregate p95 over every shard's samples. Each shard's durations are its own
 * sequence numbers + 1, so the merged set is 1..TOTAL_SESSIONS and the expected
 * percentile follows from the workload rather than from a pinned literal.
 */
const EXPECTED_P95_MS = (() => {
  const merged = Array.from({ length: TOTAL_SESSIONS }, (_, sequence) => sequence + 1).sort(
    (a, b) => a - b
  );
  const rank = Math.ceil(0.95 * merged.length) - 1;
  return merged[rank];
})();

const PEAK = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) =>
  shardPeak(index)
).reduce(
  (best, candidate) => ({
    total: Math.max(best.total, candidate.total),
    ringside: Math.max(best.ringside, candidate.ringside),
  }),
  { total: 0, ringside: 0 }
);

function shardSequences(index: number): number[] {
  return Array.from({ length: TOTAL_SESSIONS }, (_, sequence) => sequence).filter(
    sequence => sequence % DISTRIBUTED_G9_SHARD_COUNT === index
  );
}

/**
 * Each shard's intervals are placed 10 s apart and are 9 s wide, so no two shards
 * ever overlap. The true simultaneous peak is therefore the busiest SINGLE shard,
 * which is what lets this fixture catch an aggregation that sums shard-local
 * maxima instead of merging intervals.
 *
 * Reuses the runner's own primitive rather than restating the fixture's interval
 * arithmetic: a hand-copied version could be edited into agreement with a broken
 * aggregator and stop failing.
 */
function shardPeak(index: number): { total: number; ringside: number } {
  return calculatePeakActiveWorkflows(
    shardArtifact(index).observation.sessionLifecycle.activityIntervals
  );
}

function shardArtifact(index: number): LoadShardArtifact {
  const sequences = shardSequences(index);
  const sessionCount = sequences.length;
  const scoringDurationsMs = sequences.map(sequence => sequence + 1);
  const ringsideSessions = sequences.filter(sequence => sequence < RINGSIDE_SESSIONS).length;
  // One below the session count, so the aggregate peak stays a real cross-shard
  // maximum rather than a sum of shard-local ones.
  const ringsidePeak = Math.max(0, ringsideSessions - 1);
  const intervalBaseMs = 1_000 + index * 10_000;
  const observation: LoadObservation = {
    concurrentSessions: sessionCount,
    ringsideSessions,
    sessionLifecycle: {
      configuredSessions: sessionCount,
      preparedSessions: sessionCount,
      startedWorkflows: sessionCount,
      completedWorkflows: sessionCount,
      failedWorkflows: 0,
      peakActiveWorkflows: sessionCount,
      configuredRingsideSessions: ringsideSessions,
      preparedRingsideSessions: ringsideSessions,
      startedRingsideWorkflows: ringsideSessions,
      completedRingsideWorkflows: ringsideSessions,
      failedRingsideWorkflows: 0,
      peakActiveRingsideWorkflows: ringsidePeak,
      activityIntervals: Array.from({ length: sessionCount }, (_, offset) => {
        const inPeakBatch =
          offset < ringsidePeak ||
          (offset >= ringsideSessions && offset < ringsideSessions + (20 - ringsidePeak));
        return {
          sequence: sequences[offset],
          ringside: offset < ringsideSessions,
          startedAtMs: intervalBaseMs + (inPeakBatch ? 0 : 5_000),
          finishedAtMs: intervalBaseMs + (inPeakBatch ? 5_000 : 9_000),
        };
      }),
    },
    generator: {
      shards: [
        {
          shardIndex: index,
          samplingWindow: 'active-load' as const,
          logicalCpuCount: 2,
          samplingDurationMs: 600_000,
          sampleCount: 600,
          hostSampleCoveragePercent: 100,
          hostCpuP95Percent: 60 + index,
          hostCpuPeakPercent: 80 + index,
          hostMemoryPeakPercent: 70,
          hostLoad1mPeak: 3,
          eventLoopDelayP95Ms: 20,
          eventLoopDelayMaxMs: 80,
          browserControlP95Ms: 50,
          browserControlMaxMs: 200,
          browserControlAttempts: 600,
          browserControlSamples: 600,
          browserControlFailures: 0,
          browserControlAttemptCoveragePercent: 100,
          contextPreparationMs: 40_000,
          startHeadroomMs: 120_000,
        },
      ],
    },
    requestCount: PER_SHARD_REQUESTS,
    failedRequestCount: 0,
    workflowFailures: 0,
    workflowFailureDetails:
      index === 1 || index === 2
        ? [
            {
              workload: 'run-order-read',
              route: '/at-show/show-1/class/class-1',
              message: 'Dog card timed out',
              count: index === 1 ? 2 : 3,
            },
          ]
        : [],
    scoringWriteP95Ms: scoringDurationsMs.at(-2) ?? Number.POSITIVE_INFINITY,
    apiP95Ms: scoringDurationsMs.at(-2) ?? Number.POSITIVE_INFINITY,
    pageP95Ms: 1_000,
    errorRate: 0,
    throughputRps: 15,
    availabilityPercent: 100,
    scoringWriteAttempts: 110,
    serializationFailures: 0,
    retryAttempts: 0,
    retrySuccesses: 0,
    exhaustedRetries: 0,
    maxReplicationQueueDepth: index + 1,
    finalReplicationQueueDepth: 0,
    parkedReplicationWrites: 0,
    queueTelemetryFailures: 0,
    expectedPersistedScores: PER_SHARD_EXPECTED_SCORES,
    persistedScores: PER_SHARD_EXPECTED_SCORES,
  };
  const samples: LoadMetricSamples = {
    scoringDurationsMs,
    apiDurationsMs: scoringDurationsMs,
    pageDurationsMs: [1_000],
  };

  return {
    schemaVersion: 2,
    runId: '12345-1',
    startAtMs: 1_785_283_200_000,
    startedAtMs: 1_785_283_200_000 + index,
    elapsedMs: 600_000,
    shard: { count: DISTRIBUTED_G9_SHARD_COUNT, index },
    assignmentSequences: sequences,
    target,
    scenarioId: 'normal',
    observation,
    samples,
  };
}

function platformArtifact(): LoadPlatformArtifact {
  return {
    schemaVersion: 1,
    runId: '12345-1',
    startAtMs: 1_785_283_200_000,
    platform: {
      peakCpuPercent: 60,
      peakIoPercent: 20,
      peakConnections: 40,
      connectionCap: 60,
      statementDeltas: [
        {
          queryId: 'query-1',
          calls: 440,
          rows: 440,
          totalExecTimeMs: 4_400,
          meanExecTimeMs: 10,
        },
      ],
    },
  };
}

describe('distributed load aggregation', () => {
  it('reports missing shard indexes before aggregation', () => {
    expect(() => assertShardArtifactCount([])).toThrow(
      'Expected exactly 16 load shard artifacts; found 0. Missing shard(s): 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15.'
    );
  });

  it('writes a failure artifact without requiring a valid load target', () => {
    const directory = mkdtempSync(join(tmpdir(), 'myk9-load-shard-'));
    try {
      const path = writeLoadShardFailureArtifact(
        {
          schemaVersion: 1,
          runId: 'run-1',
          startAtMs: 0,
          shard: { count: DISTRIBUTED_G9_SHARD_COUNT, index: 8 },
          scenarioId: G9_NORMAL_SCENARIO.id,
          error: { name: 'Error', message: 'missed synchronized start' },
        },
        directory
      );

      expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({
        shard: { index: 8 },
        error: { message: 'missed synchronized start' },
      });
      expect(() =>
        writeLoadShardFailureArtifact(
          {
            schemaVersion: 1,
            runId: 'run-1',
            startAtMs: 0,
            shard: { count: DISTRIBUTED_G9_SHARD_COUNT, index: 8 },
            scenarioId: G9_NORMAL_SCENARIO.id,
            error: { name: 'Error', message: 'unsafe path' },
          },
          directory,
          '../escape.json'
        )
      ).toThrow('Invalid load shard failure artifact filename');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('retains failed reconciliation evidence through JSON and rejects the complete run', () => {
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) =>
      shardArtifact(index)
    );
    artifacts[7].observation.persistedScores = null;
    artifacts[7].observation.persistenceFailures = [{ kind: 'http', status: 503, entryCount: 6 }];
    const result = aggregateLoadShardArtifacts(
      JSON.parse(JSON.stringify(artifacts)),
      G9_NORMAL_SCENARIO,
      platformArtifact()
    );

    expect(result.observation.persistedScores).toBeNull();
    expect(result.observation.persistenceFailures).toEqual([
      { kind: 'http', status: 503, entryCount: 6, shardIndex: 7 },
    ]);
    expect(result.observation.requestCount).toBe(PER_SHARD_REQUESTS * DISTRIBUTED_G9_SHARD_COUNT);
    expect(evaluateLoadResult(G9_NORMAL_SCENARIO, result.observation).failures).toContain(
      'Persisted scoring results did not reconcile.'
    );
  });

  it('keeps each shard verification and tells an unfinished check from a real gap', () => {
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) =>
      shardArtifact(index)
    );
    artifacts[0].observation.persistedScores = null;
    artifacts[0].observation.persistenceVerifications = [
      {
        status: 'incomplete',
        expected: 8,
        observed: null,
        missingEntryIds: [],
        attempts: [{ startedAfterMs: 0, durationMs: 15_000, outcome: 'timeout', status: 0 }],
      },
    ];
    artifacts[2].observation.persistenceVerifications = [
      {
        status: 'mismatch',
        expected: 8,
        observed: 7,
        missingEntryIds: ['entry-27'],
        attempts: [{ startedAfterMs: 0, durationMs: 90, outcome: 'ok', status: 200 }],
      },
    ];
    const result = aggregateLoadShardArtifacts(
      JSON.parse(JSON.stringify(artifacts)),
      G9_NORMAL_SCENARIO,
      platformArtifact()
    );

    expect(result.observation.persistenceVerifications?.map(v => [v.shardIndex, v.status])).toEqual(
      [
        [0, 'incomplete'],
        [2, 'mismatch'],
      ]
    );
    const failures = evaluateLoadResult(G9_NORMAL_SCENARIO, result.observation).failures;
    expect(failures).toContain(
      'Persisted-score verification was incomplete on shard 0: persistence is unknown, not confirmed lost.'
    );
    expect(failures).toContain(
      'Persisted scores were missing on the server: 1 expected score(s) not found on shard 2.'
    );
  });

  it('combines every manifest without summing temporally disjoint shard peaks', () => {
    const result = aggregateLoadShardArtifacts(
      Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => shardArtifact(index)),
      G9_NORMAL_SCENARIO,
      platformArtifact()
    );

    expect(result.target).toEqual(target);
    expect(result.observation).toMatchObject({
      concurrentSessions: TOTAL_SESSIONS,
      ringsideSessions: RINGSIDE_SESSIONS,
      sessionLifecycle: {
        configuredSessions: TOTAL_SESSIONS,
        preparedSessions: TOTAL_SESSIONS,
        startedWorkflows: TOTAL_SESSIONS,
        completedWorkflows: TOTAL_SESSIONS,
        failedWorkflows: 0,
        peakActiveWorkflows: PEAK.total,
        configuredRingsideSessions: RINGSIDE_SESSIONS,
        preparedRingsideSessions: RINGSIDE_SESSIONS,
        startedRingsideWorkflows: RINGSIDE_SESSIONS,
        completedRingsideWorkflows: RINGSIDE_SESSIONS,
        failedRingsideWorkflows: 0,
        peakActiveRingsideWorkflows: PEAK.ringside,
      },
      generator: {
        // Every shard's evidence is preserved separately and in index order --
        // the property that lets a single saturated runner be identified.
        shards: Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => ({
          shardIndex: index,
          hostCpuP95Percent: 60 + index,
        })),
      },
      requestCount: PER_SHARD_REQUESTS * DISTRIBUTED_G9_SHARD_COUNT,
      scoringWriteP95Ms: EXPECTED_P95_MS,
      apiP95Ms: EXPECTED_P95_MS,
      pageP95Ms: 1_000,
      throughputRps: (PER_SHARD_REQUESTS * DISTRIBUTED_G9_SHARD_COUNT) / 600,
      expectedPersistedScores: PER_SHARD_EXPECTED_SCORES * DISTRIBUTED_G9_SHARD_COUNT,
      persistedScores: PER_SHARD_EXPECTED_SCORES * DISTRIBUTED_G9_SHARD_COUNT,
      maxReplicationQueueDepth: DISTRIBUTED_G9_SHARD_COUNT,
      finalReplicationQueueDepth: 0,
      parkedReplicationWrites: 0,
      workflowFailureDetails: [
        {
          workload: 'run-order-read',
          route: '/at-show/show-1/class/class-1',
          message: 'Dog card timed out',
          count: 5,
        },
      ],
      platform: { peakConnections: 40, connectionCap: 60 },
    });
  });

  it.each([
    [
      'missing shard',
      Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT - 1 }, (_, index) => shardArtifact(index)),
    ],
    [
      'duplicate shard',
      [
        ...Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT - 1 }, (_, index) =>
          shardArtifact(index)
        ),
        shardArtifact(DISTRIBUTED_G9_SHARD_COUNT - 2),
      ],
    ],
    [
      'late shard',
      [
        ...Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT - 1 }, (_, index) =>
          shardArtifact(index)
        ),
        {
          ...shardArtifact(DISTRIBUTED_G9_SHARD_COUNT - 1),
          startedAtMs: shardArtifact(0).startAtMs + 5_001,
        },
      ],
    ],
  ])('rejects a %s', (_name, artifacts) => {
    expect(() =>
      aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, platformArtifact())
    ).toThrow();
  });

  it('pools the method-aware write series across shards and renders it (MYK9-3329)', () => {
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => {
      const artifact = shardArtifact(index);
      const writes = new WriteSeries();
      const url = 'https://p.supabase.co/rest/v1/rpc/ringside_update_entry';
      writes.response({ requestId: 'o', method: 'OPTIONS', url, status: 204, durationMs: 1 });
      writes.response({
        requestId: 'p',
        method: 'POST',
        url,
        status: 200,
        durationMs: 100 * (index + 1),
        postData: `body-${index}`,
      });
      writes.finished('p');
      artifact.observation.writeSeries = writes.observation();
      artifact.samples = { ...artifact.samples, ...writes.samples() };
      return artifact;
    });
    const { observation } = aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, undefined);
    const count = DISTRIBUTED_G9_SHARD_COUNT;

    expect(observation.writeSeries).toMatchObject({
      scoringSaves: count,
      scoringSaveP95Ms: Math.ceil(0.95 * count) * 100,
      preflights: { total: count, api: count, scoring: count },
      requests: count,
    });
    expect(describeWriteSeries(observation.writeSeries)).toContain(`saves ${count}`);

    artifacts[0].samples = { ...artifacts[0].samples, scoringSaveDurationsMs: undefined };
    expect(
      aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, undefined).observation.writeSeries
    ).toBeUndefined();
  });

  it('sums the virtual-user request split through to the rendered evidence (MYK9-126)', () => {
    // Run 39390552156 reported 0 virtual-user requests while every shard carried ~250.
    const counts = new Map([
      [0, 240],
      [1, 280],
    ]);
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => {
      const artifact = shardArtifact(index);
      const virtualUserRequestCount = counts.get(index) ?? 0;
      artifact.observation.virtualUserRequestCount = virtualUserRequestCount;
      artifact.observation.browserRequestCount = PER_SHARD_REQUESTS - virtualUserRequestCount;
      return artifact;
    });
    const { observation } = aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, undefined);

    expect(observation.virtualUserRequestCount).toBe(520);
    expect(observation.browserRequestCount).toBe(
      PER_SHARD_REQUESTS * DISTRIBUTED_G9_SHARD_COUNT - 520
    );
    const evidence = buildLoadEvidence({
      target,
      scenario: G9_NORMAL_SCENARIO,
      observation,
      evaluation: evaluateLoadResult(G9_NORMAL_SCENARIO, observation),
    });
    expect(renderLoadEvidenceMarkdown(evidence)).toContain(
      `(browser/API virtual user): ${PER_SHARD_REQUESTS * DISTRIBUTED_G9_SHARD_COUNT - 520} / 520 `
    );
  });

  it('sums the skipped virtual-reader polls through to the rendered evidence (MYK9-1271)', () => {
    // A poll skipped because the previous pass was still running is how a slow
    // target shows up in a run that reports healthy request counts. An aggregate
    // that dropped the field would read as "no reader ever fell behind".
    const skipped = new Map([
      [0, 7],
      [2, 5],
    ]);
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => {
      const artifact = shardArtifact(index);
      artifact.observation.virtualUserSkippedPasses = skipped.get(index) ?? 0;
      return artifact;
    });
    const { observation } = aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, undefined);

    expect(observation.virtualUserSkippedPasses).toBe(12);
    const evidence = buildLoadEvidence({
      target,
      scenario: G9_NORMAL_SCENARIO,
      observation,
      evaluation: evaluateLoadResult(G9_NORMAL_SCENARIO, observation),
    });
    expect(renderLoadEvidenceMarkdown(evidence)).toContain(
      'Virtual-reader polls skipped (previous pass still running): 12'
    );
  });

  it('sums writes parked on devices and fails the run though every queue drained (MYK9-3259)', () => {
    // Dec 19 Small run: one score per judge sat in the device dead-letter store
    // while every final queue read 0, so only the score count said anything.
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => {
      const artifact = shardArtifact(index);
      artifact.observation.parkedReplicationWrites = index < 3 ? 1 : 0;
      return artifact;
    });
    const { observation } = aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, undefined);

    expect(observation.finalReplicationQueueDepth).toBe(0);
    expect(observation.parkedReplicationWrites).toBe(3);
    const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, observation);
    expect(evaluation.failures).toContain('Writes were parked as refused on devices.');
    const evidence = buildLoadEvidence({
      target,
      scenario: G9_NORMAL_SCENARIO,
      observation,
      evaluation,
    });
    expect(renderLoadEvidenceMarkdown(evidence)).toContain(
      'Writes parked as refused on devices: 3'
    );
  });

  it('sums reader cadence mixes across shards and names them in the evidence (MYK9-3027)', () => {
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => {
      const artifact = shardArtifact(index);
      artifact.observation.virtualUserCadenceMix = {
        configuredSubscribedPercent: 80,
        subscribedReaders: 12,
        sixtySecondReaders: 3,
      };
      return artifact;
    });
    const { observation } = aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, undefined);
    expect(observation.virtualUserCadenceMix).toEqual({
      configuredSubscribedPercent: 80,
      subscribedReaders: 12 * DISTRIBUTED_G9_SHARD_COUNT,
      sixtySecondReaders: 3 * DISTRIBUTED_G9_SHARD_COUNT,
    });
    const evidence = buildLoadEvidence({
      target,
      scenario: G9_NORMAL_SCENARIO,
      observation,
      evaluation: evaluateLoadResult(G9_NORMAL_SCENARIO, observation),
    });
    expect(renderLoadEvidenceMarkdown(evidence)).toContain('80% connected (3 to 5 min)');
  });

  it('refuses an aggregate where some shards did not record a cadence mix (MYK9-3027)', () => {
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => {
      const artifact = shardArtifact(index);
      if (index > 0) {
        artifact.observation.virtualUserCadenceMix = {
          configuredSubscribedPercent: 80,
          subscribedReaders: 1,
          sixtySecondReaders: 1,
        };
      }
      return artifact;
    });
    expect(() => aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, undefined)).toThrow(
      /did not record a reader cadence mix/
    );
  });

  it('refuses shards that ran different reader cadence mixes (MYK9-3027)', () => {
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => {
      const artifact = shardArtifact(index);
      artifact.observation.virtualUserCadenceMix = {
        configuredSubscribedPercent: index === 0 ? 0 : 80,
        subscribedReaders: 1,
        sixtySecondReaders: 1,
      };
      return artifact;
    });
    expect(() => aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, undefined)).toThrow(
      /different reader cadence mixes/
    );
  });

  it('reads a shard that predates the skipped-poll count as zero skipped', () => {
    const { observation } = aggregateLoadShardArtifacts(
      Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => shardArtifact(index)),
      G9_NORMAL_SCENARIO,
      undefined
    );
    expect(observation.virtualUserSkippedPasses).toBe(0);
  });

  it('still aggregates every valid shard when the sampler produced nothing', () => {
    // A full set of shard evidence is expensive and one-shot against shared
    // staging; a dead sampler must degrade to a recorded FAIL, not destroy it.
    const result = aggregateLoadShardArtifacts(
      Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => shardArtifact(index)),
      G9_NORMAL_SCENARIO,
      undefined
    );

    expect(result.observation.requestCount).toBe(PER_SHARD_REQUESTS * DISTRIBUTED_G9_SHARD_COUNT);
    expect(result.observation.platform).toBeUndefined();
    const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, result.observation);
    expect(evaluation.passed).toBe(false);
    expect(evaluation.failures).toContain('Required platform telemetry was missing.');
  });

  it('rejects a shard that sampled the platform itself', () => {
    // Shard 0 owned the sampler until 2026-08-26; that extra work saturated it
    // (95.3% host CPU p95 against healthy siblings) and invalidated attribution.
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) =>
      shardArtifact(index)
    );
    artifacts[0].observation.platform = platformArtifact().platform;

    expect(() =>
      aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, platformArtifact())
    ).toThrow('sampling belongs to the dedicated runner');
  });

  it.each([
    ['run', { runId: 'other-run' }],
    ['start', { startAtMs: 1_785_283_200_001 }],
    ['schema', { schemaVersion: 2 as unknown as 1 }],
  ])('rejects platform telemetry from a different %s', (_name, override) => {
    const artifacts = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) =>
      shardArtifact(index)
    );

    expect(() =>
      aggregateLoadShardArtifacts(artifacts, G9_NORMAL_SCENARIO, {
        ...platformArtifact(),
        ...override,
      })
    ).toThrow(/does not belong to this rehearsal|schema is not supported/);
  });

  it('rejects an artifact that omits runner evidence', () => {
    const artifact = shardArtifact(DISTRIBUTED_G9_SHARD_COUNT - 2);
    const invalid = {
      ...artifact,
      observation: { ...artifact.observation, generator: undefined },
    } as unknown as LoadShardArtifact;
    expect(() =>
      aggregateLoadShardArtifacts(
        [
          ...Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT - 2 }, (_, index) =>
            shardArtifact(index)
          ),
          invalid,
          shardArtifact(DISTRIBUTED_G9_SHARD_COUNT - 1),
        ],
        G9_NORMAL_SCENARIO,
        platformArtifact()
      )
    ).toThrow(/generator/i);
  });
});

describe('shard measurement windows must be comparable (MYK9-126)', () => {
  // The aggregate takes `Math.max` of every shard's elapsedMs and divides
  // throughput by it. On 2026-08-28 five shards ran the full 600 s and eleven
  // exited between 85 s and 158 s, so every percentile averaged incommensurable
  // windows and throughput was computed against a window most shards never saw.
  // Nothing failed on it: the divergence was invisible to the gate.
  it('reports no divergence when every shard ran the same window', () => {
    expect(shardWindowDivergence([600_000, 600_100, 599_900])).toBeUndefined();
  });

  it('flags the 2026-08-28 split', () => {
    const message = shardWindowDivergence([
      155_074, 154_187, 157_036, 158_024, 156_870, 140_474, 158_362, 158_410, 600_071, 85_277,
      600_082, 600_067, 86_438, 600_104, 600_256, 87_015,
    ]);
    expect(message).toBeDefined();
    expect(message).toContain('85277');
    expect(message).toContain('600256');
  });

  it('tolerates ordinary jitter', () => {
    // Shards do not stop on the same millisecond; only a structural difference
    // should fail.
    expect(shardWindowDivergence([600_000, 606_000, 597_000])).toBeUndefined();
  });

  it('needs at least two shards to say anything', () => {
    expect(shardWindowDivergence([600_000])).toBeUndefined();
    expect(shardWindowDivergence([])).toBeUndefined();
  });
});
