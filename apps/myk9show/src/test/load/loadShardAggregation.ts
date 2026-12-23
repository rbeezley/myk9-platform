import type { LoadStartMode } from './loadStartDistribution';
import { mergeWriteSeries } from './loadWriteSeries';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BrowserLoadResult } from './loadBrowserRunner';
import type { LoadEvidenceTarget } from './loadEvidence';
import type { LoadObservation, WorkflowFailureDetail } from './loadEvaluation';
import type { VirtualUserCadenceMix } from './loadVirtualUserCadenceMix';
import { mergeApiErrorCounts } from './loadErrorCodes';
import { percentile, type LoadMetricSamples } from './loadMetrics';
import type { LoadScenario } from './loadScenario';
import { scenarioSessionCount } from './loadScenario';
import {
  assertPlatformArtifactMatchesRun,
  type LoadPlatformArtifact,
} from './loadPlatformArtifact';
import { DISTRIBUTED_G9_SHARD_COUNT, type LoadShard } from './loadShard';
import { mergeRequestTraffic } from './loadRequestTraffic';
import { loadWorkloadVersion } from './loadWorkloadVersion';
import { calculatePeakActiveWorkflows } from './loadSessionLifecycle';

const MAX_START_SKEW_MS = 5_000;

export interface LoadShardArtifact {
  schemaVersion: 2;
  runId: string;
  startAtMs: number;
  startedAtMs: number;
  elapsedMs: number;
  shard: {
    count: number;
    index: number;
  };
  assignmentSequences: readonly number[];
  target: LoadEvidenceTarget;
  scenarioId: LoadScenario['id'];
  /** Total sessions in the scenario this shard was cut from (the `sessions` input). */
  sessionSize?: number;
  /** Effective browser scheduling mode. Legacy shards omit it. */
  startMode?: LoadStartMode;
  /** The reader workload the shard ran (MYK9-3244: `+class-bundle` when on); absent on older shards. */
  workloadVersion?: string;
  observation: LoadObservation;
  samples: LoadMetricSamples;
}

export interface LoadShardFailureArtifact {
  schemaVersion: 1;
  runId: string;
  startAtMs: number;
  shard: {
    count: number;
    index: number;
  };
  target?: LoadEvidenceTarget;
  scenarioId: LoadScenario['id'];
  error: {
    name: string;
    message: string;
    stack?: string;
  };
}

export function buildLoadShardArtifact(input: {
  shard: LoadShard;
  target: LoadEvidenceTarget;
  scenario: LoadScenario;
  result: BrowserLoadResult;
}): LoadShardArtifact {
  return {
    schemaVersion: 2,
    runId: input.shard.runId,
    startAtMs: input.result.startAtMs,
    startedAtMs: input.result.startedAtMs,
    elapsedMs: input.result.elapsedMs,
    shard: { count: input.shard.count, index: input.shard.index },
    assignmentSequences: input.result.assignmentSequences,
    target: input.target,
    scenarioId: input.scenario.id,
    sessionSize: scenarioSessionCount(input.scenario),
    startMode: input.result.startMode,
    workloadVersion: loadWorkloadVersion(),
    observation: input.result.observation,
    samples: input.result.samples,
  };
}

export function writeLoadShardArtifact(
  artifact: LoadShardArtifact,
  directory = process.env.LOAD_TEST_SHARD_OUTPUT_DIR ??
    resolve(process.cwd(), 'test-results/load-shards')
): string {
  mkdirSync(directory, { recursive: true });
  const outputPath = resolve(directory, `shard-${artifact.shard.index}.json`);
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  return outputPath;
}

export function assertShardArtifactCount(
  artifacts: readonly Pick<LoadShardArtifact, 'shard'>[]
): void {
  const present = new Set(
    artifacts.flatMap(artifact => {
      const index = artifact?.shard?.index;
      return Number.isInteger(index) ? [index] : [];
    })
  );
  const invalid = [...present].filter(index => index < 0 || index >= DISTRIBUTED_G9_SHARD_COUNT);
  if (invalid.length > 0) {
    throw new Error(`Invalid load shard index(es): ${invalid.join(', ')}.`);
  }
  if (
    artifacts.length === DISTRIBUTED_G9_SHARD_COUNT &&
    present.size === DISTRIBUTED_G9_SHARD_COUNT
  ) {
    return;
  }
  const missing = Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => index).filter(
    index => !present.has(index)
  );
  throw new Error(
    `Expected exactly ${DISTRIBUTED_G9_SHARD_COUNT} load shard artifacts; found ${artifacts.length}. Missing shard(s): ${missing.join(', ') || 'none'}.`
  );
}

export function writeLoadShardFailureArtifact(
  artifact: LoadShardFailureArtifact,
  directory = process.env.LOAD_TEST_SHARD_OUTPUT_DIR ??
    resolve(process.cwd(), 'test-results/load-shards'),
  fileName = `shard-${artifact.shard.index}-failure.json`
): string {
  if (!/^[A-Za-z0-9._-]+-failure\.json$/.test(fileName)) {
    throw new Error(`Invalid load shard failure artifact filename: ${fileName}`);
  }
  mkdirSync(directory, { recursive: true });
  const outputPath = resolve(directory, fileName);
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  return outputPath;
}

export function aggregateLoadShardArtifacts(
  artifacts: readonly LoadShardArtifact[],
  scenario: LoadScenario,
  // Undefined when the sampler job produced nothing. Evidence for a full set of
  // valid shards is expensive and one-shot against shared staging, so a missing
  // sampler degrades to a recorded FAIL rather than destroying the whole run.
  platformArtifact: LoadPlatformArtifact | undefined
): {
  target: LoadEvidenceTarget;
  observation: LoadObservation;
  workloadVersion?: string;
  startMode?: LoadStartMode;
} {
  validateArtifacts(artifacts, scenario);
  const workloadVersions = new Set(artifacts.map(artifact => artifact.workloadVersion));
  if (workloadVersions.size > 1) {
    throw new Error(`Shards ran different reader workloads: ${[...workloadVersions].join(', ')}.`);
  }
  if (platformArtifact) {
    assertPlatformArtifactMatchesRun(platformArtifact, {
      runId: artifacts[0].runId,
      startAtMs: artifacts[0].startAtMs,
    });
  }
  const observations = artifacts.map(artifact => artifact.observation);
  const requestCount = sum(observations, observation => observation.requestCount);
  const failedRequestCount = sum(observations, observation => observation.failedRequestCount);
  // Optional on a shard observation, so a hand-picked merge drops them silently
  // (run 39390552156 rendered 0 virtual-user requests). A shard that predates the
  // split issued only browser requests.
  const virtualUserRequestCount = sum(
    observations,
    observation => observation.virtualUserRequestCount ?? 0
  );
  const virtualUserSkippedPasses = sum(
    observations,
    observation => observation.virtualUserSkippedPasses ?? 0
  );
  const virtualUserCadenceMix = mergeCadenceMix(observations);
  const browserRequestCount = sum(
    observations,
    observation =>
      observation.browserRequestCount ??
      observation.requestCount - (observation.virtualUserRequestCount ?? 0)
  );
  const mergedTraffic = mergeRequestTraffic(observations.map(o => o.requestTraffic));
  const workflowFailures = sum(observations, observation => observation.workflowFailures);
  const workflowFailureDetails = mergeWorkflowFailureDetails(
    observations.flatMap(observation => [...observation.workflowFailureDetails])
  );
  const availabilityDenominator = requestCount + workflowFailures;
  const failures = failedRequestCount + workflowFailures;
  const elapsedMs = Math.max(...artifacts.map(artifact => artifact.elapsedMs));
  const samples = {
    scoring: artifacts.flatMap(artifact => [...artifact.samples.scoringDurationsMs]),
    api: artifacts.flatMap(artifact => [...artifact.samples.apiDurationsMs]),
    page: artifacts.flatMap(artifact => [...artifact.samples.pageDurationsMs]),
  };
  const mergedWriteSeries = mergeWriteSeries(
    artifacts.map(artifact => ({
      observation: artifact.observation.writeSeries,
      samples:
        artifact.samples.apiResponseDurationsMs && artifact.samples.scoringSaveDurationsMs
          ? {
              apiResponseDurationsMs: artifact.samples.apiResponseDurationsMs,
              scoringSaveDurationsMs: artifact.samples.scoringSaveDurationsMs,
            }
          : undefined,
    }))
  );
  const platform = platformArtifact?.platform;
  const activityIntervals = observations.flatMap(observation => [
    ...observation.sessionLifecycle.activityIntervals,
  ]);
  const globalPeaks = calculatePeakActiveWorkflows(activityIntervals);
  const sessionLifecycle = {
    configuredSessions: sum(
      observations,
      observation => observation.sessionLifecycle.configuredSessions
    ),
    preparedSessions: sum(
      observations,
      observation => observation.sessionLifecycle.preparedSessions
    ),
    startedWorkflows: sum(
      observations,
      observation => observation.sessionLifecycle.startedWorkflows
    ),
    completedWorkflows: sum(
      observations,
      observation => observation.sessionLifecycle.completedWorkflows
    ),
    failedWorkflows: sum(observations, observation => observation.sessionLifecycle.failedWorkflows),
    peakActiveWorkflows: globalPeaks.total,
    configuredRingsideSessions: sum(
      observations,
      observation => observation.sessionLifecycle.configuredRingsideSessions
    ),
    preparedRingsideSessions: sum(
      observations,
      observation => observation.sessionLifecycle.preparedRingsideSessions
    ),
    startedRingsideWorkflows: sum(
      observations,
      observation => observation.sessionLifecycle.startedRingsideWorkflows
    ),
    completedRingsideWorkflows: sum(
      observations,
      observation => observation.sessionLifecycle.completedRingsideWorkflows
    ),
    failedRingsideWorkflows: sum(
      observations,
      observation => observation.sessionLifecycle.failedRingsideWorkflows
    ),
    peakActiveRingsideWorkflows: globalPeaks.ringside,
    activityIntervals,
  };
  const generator = {
    shards: observations
      .flatMap(observation => [...observation.generator.shards])
      .sort((left, right) => left.shardIndex - right.shardIndex),
  };

  return {
    target: artifacts[0].target,
    startMode: artifacts[0].startMode,
    workloadVersion: artifacts[0].workloadVersion,
    observation: {
      concurrentSessions: sum(observations, observation => observation.concurrentSessions),
      ringsideSessions: sum(observations, observation => observation.ringsideSessions),
      sessionLifecycle,
      generator,
      requestCount,
      virtualUserRequestCount,
      virtualUserSkippedPasses,
      ...(virtualUserCadenceMix ? { virtualUserCadenceMix } : {}),
      browserRequestCount,
      failedRequestCount,
      // A shard with no tally leaves the merged tally absent, never an empty one: absent evidence
      // must not read as zero errors (MYK9-3026).
      ...(observations.every(observation => Array.isArray(observation.apiErrorCounts))
        ? { apiErrorCounts: mergeApiErrorCounts(observations.map(o => o.apiErrorCounts)) }
        : {}),
      workflowFailures,
      workflowFailureDetails,
      ...(mergedTraffic ? { requestTraffic: mergedTraffic } : {}),
      scoringWriteP95Ms: percentile(samples.scoring, 95),
      apiP95Ms: percentile(samples.api, 95),
      pageP95Ms: percentile(samples.page, 95),
      errorRate: availabilityDenominator === 0 ? 1 : failures / availabilityDenominator,
      throughputRps: requestCount / Math.max(elapsedMs / 1_000, 1),
      availabilityPercent:
        availabilityDenominator === 0
          ? 0
          : ((availabilityDenominator - failures) / availabilityDenominator) * 100,
      scoringWriteAttempts: sum(observations, observation => observation.scoringWriteAttempts),
      ...(mergedWriteSeries ? { writeSeries: mergedWriteSeries } : {}),
      serializationFailures: sum(observations, observation => observation.serializationFailures),
      retryAttempts: sum(observations, observation => observation.retryAttempts),
      retrySuccesses: sum(observations, observation => observation.retrySuccesses),
      exhaustedRetries: sum(observations, observation => observation.exhaustedRetries),
      maxReplicationQueueDepth: Math.max(
        ...observations.map(observation => observation.maxReplicationQueueDepth)
      ),
      finalReplicationQueueDepth: sum(
        observations,
        observation => observation.finalReplicationQueueDepth
      ),
      parkedReplicationWrites: sum(
        observations,
        observation => observation.parkedReplicationWrites
      ),
      queueTelemetryFailures: sum(observations, observation => observation.queueTelemetryFailures),
      expectedPersistedScores: sum(
        observations,
        observation => observation.expectedPersistedScores
      ),
      persistedScores: observations.every(
        observation =>
          Number.isSafeInteger(observation.persistedScores) &&
          observation.persistedScores !== null &&
          observation.persistedScores >= 0
      )
        ? sum(observations, observation => observation.persistedScores ?? 0)
        : null,
      persistenceFailures: artifacts.flatMap(artifact =>
        (artifact.observation.persistenceFailures ?? []).map(failure => ({
          ...failure,
          shardIndex: artifact.shard.index,
        }))
      ),
      persistenceVerifications: artifacts.flatMap(artifact =>
        (artifact.observation.persistenceVerifications ?? []).map(verification => ({
          ...verification,
          shardIndex: artifact.shard.index,
        }))
      ),
      platform,
    },
  };
}

function mergeWorkflowFailureDetails(
  details: readonly WorkflowFailureDetail[]
): WorkflowFailureDetail[] {
  const merged = new Map<string, WorkflowFailureDetail>();
  for (const detail of details) {
    const key = JSON.stringify([detail.workload, detail.route, detail.message]);
    const existing = merged.get(key);
    if (existing) existing.count += detail.count;
    else merged.set(key, { ...detail });
  }
  return [...merged.values()].sort(
    (left, right) =>
      right.count - left.count ||
      left.workload.localeCompare(right.workload) ||
      left.route.localeCompare(right.route) ||
      left.message.localeCompare(right.message)
  );
}

function validateArtifacts(artifacts: readonly LoadShardArtifact[], scenario: LoadScenario): void {
  assertShardArtifactCount(artifacts);
  const first = artifacts[0];
  const indexes = new Set<number>();
  const sequences: number[] = [];
  const expectedSessions = scenarioSessionCount(scenario);

  for (const artifact of artifacts) {
    if (
      artifact.schemaVersion !== 2 ||
      artifact.shard.count !== DISTRIBUTED_G9_SHARD_COUNT ||
      artifact.runId !== first.runId ||
      artifact.startAtMs !== first.startAtMs ||
      artifact.scenarioId !== scenario.id ||
      JSON.stringify(artifact.target) !== JSON.stringify(first.target)
    ) {
      throw new Error('Load shard manifests do not describe one synchronized rehearsal.');
    }
    const mode = artifact.startMode;
    if (mode !== undefined && mode !== 'simultaneous' && mode !== 'ramped') {
      throw new Error('Invalid load shard start mode.');
    }
    if (mode !== first.startMode) {
      throw new Error('Load shards have different or partially recorded start modes.');
    }
    if (artifact.sessionSize !== undefined && artifact.sessionSize !== expectedSessions) {
      throw new Error(
        `Load shard ${artifact.shard.index} ran a ${artifact.sessionSize}-session workload but the aggregate expects ${expectedSessions}; the sessions input must match across jobs.`
      );
    }
    if (
      artifact.observation.generator?.shards.length !== 1 ||
      artifact.observation.generator.shards[0]?.shardIndex !== artifact.shard.index
    ) {
      throw new Error(`Load shard ${artifact.shard.index} generator evidence was missing.`);
    }
    if (Math.abs(artifact.startedAtMs - artifact.startAtMs) > MAX_START_SKEW_MS) {
      throw new Error(`Load shard ${artifact.shard.index} missed the synchronized start.`);
    }
    if (indexes.has(artifact.shard.index)) {
      throw new Error(`Duplicate load shard index ${artifact.shard.index}.`);
    }
    indexes.add(artifact.shard.index);
    sequences.push(...artifact.assignmentSequences);
    // Telemetry moved to its own runner: a shard that samples the database while
    // also driving browser contexts saturates itself, which invalidates the
    // latency attribution the sampling exists to support.
    if (artifact.observation.platform) {
      throw new Error(
        `Load shard ${artifact.shard.index} collected platform telemetry; sampling belongs to the dedicated runner.`
      );
    }
  }

  const expectedSequences = Array.from({ length: expectedSessions }, (_, index) => index);
  if (
    JSON.stringify([...sequences].sort((left, right) => left - right)) !==
    JSON.stringify(expectedSequences)
  ) {
    throw new Error('Load shard assignments were missing, duplicated, or out of range.');
  }
}

/**
 * Sums the readers per cadence across shards. Shards that disagree on the
 * configured share were not started from one configuration, so their combined
 * load is neither mix: refuse rather than label it as one.
 */
function mergeCadenceMix(
  observations: readonly LoadObservation[]
): VirtualUserCadenceMix | undefined {
  const mixes = observations.flatMap(observation =>
    observation.virtualUserCadenceMix ? [observation.virtualUserCadenceMix] : []
  );
  if (mixes.length === 0) return undefined;
  if (mixes.length !== observations.length) {
    throw new Error(
      `${observations.length - mixes.length} of ${observations.length} load shards did not record a reader cadence mix; the aggregate cannot name one.`
    );
  }
  const percents = new Set(mixes.map(mix => mix.configuredSubscribedPercent));
  if (percents.size > 1) {
    throw new Error(
      `Load shards ran different reader cadence mixes (${[...percents].join('%, ')}%); they cannot be aggregated.`
    );
  }
  return {
    configuredSubscribedPercent: mixes[0].configuredSubscribedPercent,
    subscribedReaders: sum(mixes, mix => mix.subscribedReaders),
    sixtySecondReaders: sum(mixes, mix => mix.sixtySecondReaders),
  };
}

function sum<T>(values: readonly T[], select: (value: T) => number): number {
  return values.reduce((total, value) => total + select(value), 0);
}

/**
 * Shards whose measurement windows differ structurally cannot be aggregated.
 *
 * `aggregateShards` divides throughput by `Math.max(elapsedMs)` and merges every
 * shard's samples into one percentile. Both assume the shards measured the same
 * window. On 2026-08-28 they did not — five ran the scenario's full 600 s while
 * eleven exited between 85 s and 158 s, because a shard stopped as soon as its
 * browser sessions settled rather than at the scenario boundary. The aggregate
 * reported a single p95 over windows differing by 7x and nothing flagged it.
 *
 * The runner no longer ends early, so this is the guard that keeps the claim
 * honest if it ever regresses: it fails the evidence rather than averaging it.
 *
 * Tolerance is proportional, not absolute: shards never stop on the same
 * millisecond, and a fixed millisecond bar would either flag ordinary jitter on a
 * short scenario or miss a real split on a long one.
 */
const SHARD_WINDOW_TOLERANCE = 0.1;

export function shardWindowDivergence(elapsedMsPerShard: readonly number[]): string | undefined {
  const windows = elapsedMsPerShard.filter(value => Number.isFinite(value) && value > 0);
  if (windows.length < 2) return undefined;

  const longest = Math.max(...windows);
  const shortest = Math.min(...windows);
  if (longest - shortest <= longest * SHARD_WINDOW_TOLERANCE) return undefined;

  return (
    `Shard measurement windows diverged: shortest ${shortest} ms, longest ${longest} ms ` +
    `(tolerance ${SHARD_WINDOW_TOLERANCE * 100}%). Percentiles and throughput aggregated ` +
    `across unequal windows do not describe one load.`
  );
}
