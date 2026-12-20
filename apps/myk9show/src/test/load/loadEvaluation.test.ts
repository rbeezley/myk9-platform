import { describe, expect, it } from 'vitest';
import { G9_NORMAL_SCENARIO, LOAD_SCENARIOS, scenarioSessionCount } from './loadScenario';
import { LOAD_TOTAL_RING_COUNT } from './loadFixture';

// Derived, not fixed at 100/55: those were the invalid workload's numbers, and a
// hardcoded fixture would have to be edited every time rings or attendance move.
const TOTAL_SESSIONS = scenarioSessionCount(G9_NORMAL_SCENARIO);
const RINGSIDE_SESSIONS = LOAD_TOTAL_RING_COUNT;
const PEAK_SESSIONS = scenarioSessionCount(
  LOAD_SCENARIOS.find(scenario => scenario.id === 'peak')!
);
import { evaluateLoadResult, type LoadObservation } from './loadEvaluation';
import { DISTRIBUTED_G9_SHARD_COUNT } from './loadShard';

function activityIntervals(sessionCount: number, ringsideCount: number) {
  return Array.from({ length: sessionCount }, (_, sequence) => ({
    sequence,
    ringside: sequence < ringsideCount,
    startedAtMs: 1_000,
    finishedAtMs: 2_000,
  }));
}

function passingObservation(overrides: Partial<LoadObservation> = {}): LoadObservation {
  return {
    concurrentSessions: TOTAL_SESSIONS,
    ringsideSessions: RINGSIDE_SESSIONS,
    sessionLifecycle: {
      configuredSessions: TOTAL_SESSIONS,
      preparedSessions: TOTAL_SESSIONS,
      startedWorkflows: TOTAL_SESSIONS,
      completedWorkflows: TOTAL_SESSIONS,
      failedWorkflows: 0,
      peakActiveWorkflows: TOTAL_SESSIONS,
      configuredRingsideSessions: RINGSIDE_SESSIONS,
      preparedRingsideSessions: RINGSIDE_SESSIONS,
      startedRingsideWorkflows: RINGSIDE_SESSIONS,
      completedRingsideWorkflows: RINGSIDE_SESSIONS,
      failedRingsideWorkflows: 0,
      peakActiveRingsideWorkflows: RINGSIDE_SESSIONS,
      activityIntervals: activityIntervals(TOTAL_SESSIONS, RINGSIDE_SESSIONS),
    },
    generator: {
      shards: Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, shardIndex) => ({
        shardIndex,
        samplingWindow: 'active-load' as const,
        logicalCpuCount: 2,
        samplingDurationMs: 600_000,
        sampleCount: 600,
        hostSampleCoveragePercent: 100,
        hostCpuP95Percent: 70,
        hostCpuPeakPercent: 85,
        hostMemoryPeakPercent: 72,
        hostLoad1mPeak: 3.5,
        eventLoopDelayP95Ms: 20,
        eventLoopDelayMaxMs: 80,
        browserControlP95Ms: 50,
        browserControlMaxMs: 200,
        browserControlAttempts: 600,
        browserControlSamples: 600,
        browserControlFailures: 0,
        browserControlAttemptCoveragePercent: 100,
        contextPreparationMs: 45_000,
        startHeadroomMs: 120_000,
      })),
    },
    requestCount: 36_000,
    failedRequestCount: 720,
    workflowFailures: 0,
    workflowFailureDetails: [],
    scoringWriteP95Ms: 180,
    apiP95Ms: 190,
    pageP95Ms: 2_500,
    errorRate: 0.02,
    throughputRps: 60,
    availabilityPercent: 99.8,
    scoringWriteAttempts: 1_000,
    serializationFailures: 3,
    retryAttempts: 3,
    retrySuccesses: 3,
    exhaustedRetries: 0,
    maxReplicationQueueDepth: 4,
    finalReplicationQueueDepth: 0,
    parkedReplicationWrites: 0,
    queueTelemetryFailures: 0,
    expectedPersistedScores: RINGSIDE_SESSIONS,
    persistedScores: RINGSIDE_SESSIONS,
    platform: {
      peakCpuPercent: 72,
      peakIoPercent: 44,
      peakConnections: 42,
      connectionCap: 60,
      statementDeltas: [
        {
          queryId: 'ringside-update',
          calls: 1_000,
          rows: 1_000,
          totalExecTimeMs: 12_000,
          meanExecTimeMs: 12,
        },
      ],
    },
    ...overrides,
  };
}

describe('load result evaluation', () => {
  it('rejects explicit persistence failures even if counts happen to match', () => {
    const observation = passingObservation({
      persistenceFailures: [{ kind: 'http', status: 503, entryCount: 1 }],
    });
    expect(evaluateLoadResult(G9_NORMAL_SCENARIO, observation).failures).toContain(
      'Persisted scoring results did not reconcile.'
    );
  });

  it('accepts partial resource sampling when valid peaks and samples exist', () => {
    const observation = passingObservation();
    if (!observation.platform) throw new Error('Missing fixture platform');
    observation.platform.resourceSampling = {
      attempts: 10,
      succeeded: 9,
      failures: [{ kind: 'timeout', count: 1 }],
    };
    expect(evaluateLoadResult(G9_NORMAL_SCENARIO, observation)).toMatchObject({
      passed: true,
      verdict: 'pass',
      failures: [],
    });
  });

  describe('no-verdict rule', () => {
    function withSampling(
      resource: [number, number],
      connection: [number, number]
    ): LoadObservation {
      const observation = passingObservation();
      if (!observation.platform) throw new Error('Missing fixture platform');
      observation.platform.resourceSampling = {
        attempts: resource[0],
        succeeded: resource[1],
        failures: [],
      };
      observation.platform.connectionSampling = {
        attempts: connection[0],
        succeeded: connection[1],
      };
      return observation;
    }

    it('returns NO VERDICT, not a pass and not a threshold failure, below 80% resource coverage', () => {
      const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, withSampling([14, 2], [450, 450]));
      expect(evaluation.verdict).toBe('no-verdict');
      expect(evaluation.passed).toBe(false);
      expect(evaluation.failures).toEqual([]);
      expect(evaluation.noVerdictReasons).toHaveLength(1);
      expect(evaluation.noVerdictReasons[0]).toContain('Resource (CPU/IO) sampling covered 14.3%');
    });

    it('returns NO VERDICT below 80% connection coverage and explains the withheld peak', () => {
      const observation = withSampling([10, 10], [450, 300]);
      if (!observation.platform) throw new Error('Missing fixture platform');
      observation.platform.peakConnections = Number.NaN;
      const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, observation);
      expect(evaluation.verdict).toBe('no-verdict');
      expect(evaluation.failures).toEqual([]);
      expect(evaluation.noVerdictReasons[0]).toContain('Connection sampling covered 66.7%');
    });

    it('fails a measured connection breach even when resource sampling failed (61 of 60)', () => {
      const observation = withSampling([14, 2], [450, 450]);
      if (!observation.platform) throw new Error('Missing fixture platform');
      observation.platform.peakConnections = 61;
      observation.platform.peakCpuPercent = Number.NaN;
      observation.platform.peakIoPercent = Number.NaN;
      const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, observation);
      expect(evaluation.verdict).toBe('fail');
      expect(evaluation.failures).toContain('Peak database connections exceeded the verified cap.');
      expect(evaluation.noVerdictReasons).toHaveLength(1);
    });

    it('fails on the observed lower bound when probes were lost (61 of 60, 300 of 450)', () => {
      const observation = withSampling([10, 10], [450, 300]);
      if (!observation.platform) throw new Error('Missing fixture platform');
      observation.platform.peakConnections = Number.NaN;
      observation.platform.observedPeakConnections = 61;
      const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, observation);
      expect(evaluation.verdict).toBe('fail');
      expect(evaluation.failures).toContain('Peak database connections exceeded the verified cap.');
    });

    it('never passes on a partial lower bound under the cap', () => {
      const observation = withSampling([10, 10], [450, 440]);
      if (!observation.platform) throw new Error('Missing fixture platform');
      observation.platform.peakConnections = Number.NaN;
      observation.platform.observedPeakConnections = 30;
      const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, observation);
      expect(evaluation.passed).toBe(false);
      expect(evaluation.verdict).not.toBe('pass');
    });

    it('does not let missing connection telemetry hide a measured resource result', () => {
      // The evaluation has no CPU/IO threshold to breach (peaks are required
      // present, not bounded), so the mirror is: lost connection probes yield
      // NO VERDICT with the measured CPU/IO preserved, not a fabricated failure.
      const observation = withSampling([10, 10], [450, 300]);
      if (!observation.platform) throw new Error('Missing fixture platform');
      observation.platform.peakConnections = Number.NaN;
      const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, observation);
      expect(evaluation.verdict).toBe('no-verdict');
      expect(evaluation.failures).toEqual([]);
      expect(observation.platform.peakCpuPercent).toBeGreaterThanOrEqual(0);
    });

    it('reports both reasons when both coverages are low', () => {
      const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, withSampling([10, 1], [10, 1]));
      expect(evaluation.noVerdictReasons).toHaveLength(2);
    });

    it('treats exactly 80% as enough', () => {
      expect(evaluateLoadResult(G9_NORMAL_SCENARIO, withSampling([10, 8], [10, 8]))).toMatchObject({
        verdict: 'pass',
        passed: true,
      });
    });

    it('stays a FAIL when a real threshold is missed, whatever the coverage', () => {
      const observation = withSampling([14, 2], [450, 450]);
      observation.errorRate = 0.5;
      const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, observation);
      expect(evaluation.verdict).toBe('fail');
      expect(evaluation.failures.join(' ')).toMatch(/Error rate 0\.5 was missing or not under/);
    });

    it('does not apply to a missing platform artifact, which stays a failure', () => {
      const evaluation = evaluateLoadResult(
        G9_NORMAL_SCENARIO,
        passingObservation({ platform: undefined })
      );
      expect(evaluation.verdict).toBe('fail');
      expect(evaluation.failures).toContain('Required platform telemetry was missing.');
    });
  });

  it('has no verdict when resource sampling produced no valid sample', () => {
    const observation = passingObservation();
    if (!observation.platform) throw new Error('Missing fixture platform');
    observation.platform.resourceSampling = {
      attempts: 3,
      succeeded: 0,
      failures: [{ kind: 'timeout', count: 3 }],
    };
    observation.platform.peakCpuPercent = Number.NaN;
    observation.platform.peakIoPercent = Number.NaN;
    const evaluation = evaluateLoadResult(G9_NORMAL_SCENARIO, observation);
    expect(evaluation.verdict).toBe('no-verdict');
    expect(evaluation.failures).not.toContain('Required platform telemetry was missing.');
  });

  it('passes G9 only when every Normal workload and platform target is present', () => {
    expect(evaluateLoadResult(G9_NORMAL_SCENARIO, passingObservation())).toMatchObject({
      passed: true,
      gateEligible: true,
      gate: 'G9',
      failures: [],
    });
  });

  it.each([
    // The 2026-11-17 contract metrics (API/scoring p95, throughput, error rate)
    // are proven in loadG9Acceptance.test.ts, through to the evidence ceiling.
    ['ringside sessions', { ringsideSessions: 49 }],
    ['error rate', { errorRate: 0.051 }],
    ['availability', { availabilityPercent: 99.4 }],
    ['queue drain', { finalReplicationQueueDepth: 1 }],
    ['writes parked as refused', { parkedReplicationWrites: 1 }],
    ['queue telemetry', { queueTelemetryFailures: 1 }],
    ['persistence reconciliation', { persistedScores: 54 }],
    ['platform metrics', { platform: undefined }],
    [
      'missing connection samples',
      { platform: { ...passingObservation().platform!, peakConnections: Number.NaN } },
    ],
    [
      'missing final statement snapshot',
      { platform: { ...passingObservation().platform!, statementDeltas: [] } },
    ],
    ['connection cap', { platform: { ...passingObservation().platform!, connectionCap: 61 } }],
    ['generator evidence', { generator: undefined }],
    [
      'prepared sessions',
      {
        sessionLifecycle: {
          ...passingObservation().sessionLifecycle,
          preparedSessions: 99,
        },
      },
    ],
  ] satisfies Array<[string, Partial<LoadObservation>]>)(
    'fails Normal when %s misses',
    (_name, overrides) => {
      const result = evaluateLoadResult(G9_NORMAL_SCENARIO, passingObservation(overrides));
      expect(result.passed).toBe(false);
      expect(result.failures.length).toBeGreaterThan(0);
    }
  );

  it('uses the Peak error budget without making the result gate-eligible', () => {
    const peak = LOAD_SCENARIOS.find(scenario => scenario.id === 'peak');
    if (!peak) throw new Error('Missing Peak scenario');

    const result = evaluateLoadResult(
      peak,
      passingObservation({
        // Peak scales readers, never scorers: a busier platform means more people
        // watching, not more judges crowding a ring. Ringside therefore stays at
        // the fixture's ring count in every scenario.
        concurrentSessions: PEAK_SESSIONS,
        ringsideSessions: RINGSIDE_SESSIONS,
        sessionLifecycle: {
          configuredSessions: PEAK_SESSIONS,
          preparedSessions: PEAK_SESSIONS,
          startedWorkflows: PEAK_SESSIONS,
          completedWorkflows: PEAK_SESSIONS,
          failedWorkflows: 0,
          peakActiveWorkflows: PEAK_SESSIONS,
          configuredRingsideSessions: RINGSIDE_SESSIONS,
          preparedRingsideSessions: RINGSIDE_SESSIONS,
          startedRingsideWorkflows: RINGSIDE_SESSIONS,
          completedRingsideWorkflows: RINGSIDE_SESSIONS,
          failedRingsideWorkflows: 0,
          peakActiveRingsideWorkflows: RINGSIDE_SESSIONS,
          activityIntervals: activityIntervals(PEAK_SESSIONS, RINGSIDE_SESSIONS),
        },
        errorRate: 0.09,
        throughputRps: 110,
        availabilityPercent: 99.2,
      })
    );

    expect(result.passed).toBe(true);
    expect(result.informational).toBe(true);
    expect(result.gateEligible).toBe(false);
    expect(result.gate).toBeNull();
  });

  it('defines the serialization-failure rate over all scoring attempts', () => {
    const result = evaluateLoadResult(
      G9_NORMAL_SCENARIO,
      passingObservation({ scoringWriteAttempts: 200, serializationFailures: 5 })
    );

    expect(result.derived.serializationFailureRate).toBe(0.025);
  });

  it('records runner-contaminated page p95 without using it as a backend gate', () => {
    const result = evaluateLoadResult(
      G9_NORMAL_SCENARIO,
      passingObservation({ pageP95Ms: 30_000 })
    );

    expect(result.passed).toBe(true);
    expect(result.failures).not.toContain('Page p95 exceeded or was missing.');
  });

  it('fails closed when a runner supplies only a token sample', () => {
    const passing = passingObservation();
    const shards = passing.generator.shards.map(shard =>
      shard.shardIndex === 1
        ? {
            ...shard,
            sampleCount: 1,
            hostSampleCoveragePercent: 100,
            browserControlAttempts: 1,
            browserControlSamples: 1,
            browserControlAttemptCoveragePercent: 100,
          }
        : shard
    );

    const result = evaluateLoadResult(
      G9_NORMAL_SCENARIO,
      passingObservation({ generator: { shards } })
    );

    expect(result.passed).toBe(false);
    expect(result.failures).toContain(
      'Required per-runner generator evidence was missing or incomplete.'
    );
    expect(result.derived.generatorAttributionValid).toBe(false);
  });

  it('rejects legacy generator evidence that includes preparation idle time', () => {
    const observation = passingObservation();
    for (const shard of observation.generator.shards) delete shard.samplingWindow;
    const result = evaluateLoadResult(G9_NORMAL_SCENARIO, observation);
    expect(result.passed).toBe(false);
    expect(result.derived.generatorAttributionValid).toBe(false);
    expect(result.failures).toContain(
      'Required per-runner generator evidence was missing or incomplete.'
    );
  });

  it('identifies a saturated runner and invalidates backend latency attribution', () => {
    const passing = passingObservation();
    const shards = passing.generator.shards.map(shard =>
      shard.shardIndex === 2 ? { ...shard, hostCpuP95Percent: 95 } : shard
    );

    const result = evaluateLoadResult(
      G9_NORMAL_SCENARIO,
      passingObservation({ generator: { shards } })
    );

    expect(result.passed).toBe(false);
    expect(result.failures).toContain(
      'Generator saturation made backend latency attribution invalid on runner shard(s): 2.'
    );
    expect(result.derived).toMatchObject({
      generatorAttributionValid: false,
      saturatedGeneratorShards: [2],
    });
  });
});
