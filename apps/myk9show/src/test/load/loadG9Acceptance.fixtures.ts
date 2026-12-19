import type { LoadObservation } from './loadEvaluation';
import { G9_CONTRACT } from './loadG9Contract';
import { DISTRIBUTED_G9_SHARD_COUNT } from './loadShard';

/**
 * A complete G9 run that meets every target, so each acceptance case can break
 * exactly one thing and observe the verdict. The shape defaults to the contract
 * workload; pass a reduced rung's shape to model a healthy ladder run.
 */
export function passingG9Observation(
  overrides: Partial<LoadObservation> = {},
  shape: { total: number; ringside: number } = {
    total: G9_CONTRACT.totalSessions,
    ringside: G9_CONTRACT.scoringSessions,
  }
): LoadObservation {
  const { total, ringside } = shape;
  return {
    concurrentSessions: total,
    ringsideSessions: ringside,
    sessionLifecycle: {
      configuredSessions: total,
      preparedSessions: total,
      startedWorkflows: total,
      completedWorkflows: total,
      failedWorkflows: 0,
      peakActiveWorkflows: total,
      configuredRingsideSessions: ringside,
      preparedRingsideSessions: ringside,
      startedRingsideWorkflows: ringside,
      completedRingsideWorkflows: ringside,
      failedRingsideWorkflows: 0,
      peakActiveRingsideWorkflows: ringside,
      activityIntervals: Array.from({ length: total }, (_, sequence) => ({
        sequence,
        ringside: sequence < ringside,
        startedAtMs: 1_000,
        finishedAtMs: 3_000,
      })),
    },
    generator: {
      shards: Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, shardIndex) => ({
        shardIndex,
        logicalCpuCount: 4,
        sampleCount: 100,
        samplingDurationMs: 100_000,
        samplingWindow: 'active-load' as const,
        hostSampleCoveragePercent: 100,
        hostCpuP95Percent: 50,
        hostCpuPeakPercent: 60,
        hostMemoryPeakPercent: 20,
        hostLoad1mPeak: 2,
        eventLoopDelayP95Ms: 10,
        eventLoopDelayMaxMs: 20,
        browserControlP95Ms: 10,
        browserControlMaxMs: 20,
        browserControlAttempts: 100,
        browserControlSamples: 100,
        browserControlFailures: 0,
        browserControlAttemptCoveragePercent: 100,
        contextPreparationMs: 4_000,
        startHeadroomMs: 100_000,
      })),
    },
    requestCount: 100_000,
    failedRequestCount: 0,
    workflowFailures: 0,
    workflowFailureDetails: [],
    scoringWriteP95Ms: 150,
    apiP95Ms: 150,
    pageP95Ms: 500,
    errorRate: 0,
    throughputRps: 60,
    availabilityPercent: 100,
    scoringWriteAttempts: 100,
    serializationFailures: 0,
    retryAttempts: 0,
    retrySuccesses: 0,
    exhaustedRetries: 0,
    maxReplicationQueueDepth: 1,
    finalReplicationQueueDepth: 0,
    parkedReplicationWrites: 0,
    queueTelemetryFailures: 0,
    expectedPersistedScores: 10,
    persistedScores: 10,
    platform: {
      peakCpuPercent: 40,
      peakIoPercent: 10,
      peakConnections: 30,
      connectionCap: 60,
      statementDeltas: [{ queryId: '1', calls: 1, rows: 1, totalExecTimeMs: 1, meanExecTimeMs: 1 }],
    },
    ...overrides,
  };
}
