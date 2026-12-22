import type { WriteSeriesObservation } from './loadWriteSeries';
import {
  scenarioRingsideSessionCount,
  scenarioSessionCount,
  type LoadScenario,
  type LoadWorkloadKind,
} from './loadScenario';
import { assessGeneratorShard, type GeneratorShardObservation } from './loadGeneratorSampler';
import {
  calculatePeakActiveWorkflows,
  type LoadSessionLifecycleObservation,
} from './loadSessionLifecycle';
import { DISTRIBUTED_G9_SHARD_COUNT } from './loadShard';
import type { PersistenceFailure, PersistenceVerification } from './loadPersistence';
import type { VirtualUserCadenceMix } from './loadVirtualUserCadenceMix';
import type { ApiErrorCount } from './loadErrorCodes';
import type { ConnectionSamplingFailure } from './loadPlatformSamplingPlan';
import { noVerdictReasons, verdictOf, type LoadVerdict } from './loadVerdict';
import { contractMetricFailures, g9ContractMismatches } from './loadG9Contract';
import { simultaneousStartReason, type LoadStartMode } from './loadStartDistribution';
import type {
  PlatformMemoryReading,
  PlatformPressureSample,
  PlatformPressureSummary,
} from './loadPlatformPressure';
import type { DatabaseActivityObservation } from './loadPlatformDatabase';
import type { RequestTrafficObservation } from './loadRequestTraffic';
import type { PlatformResourceSample, PlatformResourceSummary } from './loadPlatformResources';

export interface ResourceSamplingFailure {
  kind: 'http' | 'timeout' | 'transport' | 'invalid-counters' | 'stale-counters';
  status?: number;
  count: number;
}

export interface StatementDelta {
  queryId: string;
  calls: number;
  rows: number;
  totalExecTimeMs: number;
  meanExecTimeMs: number;
  /** Command plus the public tables or functions it mentions; never statement text. Absent when unavailable. */
  label?: string;
}

export interface ScheduledWriteDelta {
  source: string;
  unit: 'job_runs' | 'rows';
  before: number;
  after: number;
  writes: number;
}

export interface PlatformObservation {
  peakCpuPercent: number;
  peakIoPercent: number;
  peakConnections: number;
  /**
   * What sampling actually saw, kept separate from the gate fields above.
   *
   * A LOWER BOUND on the true peak — sampling can miss a spike but cannot invent
   * one — so it is diagnostic evidence, never a pass. The gate reads the fields
   * above and nothing here (MYK9-126).
   */
  observedPeakCpuPercent?: number;
  observedPeakIoPercent?: number;
  observedPeakConnections?: number;
  connectionCap: number;
  statementDeltas: readonly StatementDelta[];
  /** Whole-window totals over every statement, not only the top ones (MYK9-3200). */
  statementTotals?: {
    statements: number;
    calls: number;
    totalExecTimeMs: number;
    incomparableStatements: number;
  };
  /** Milliseconds between the baseline and closing statement snapshots; the span the totals cover. */
  statementWindowMs?: number;
  /** Bounded before/after counts for scheduled and health-snapshot writers. */
  scheduledWriteDeltas?: readonly ScheduledWriteDelta[];
  scheduledWriteCapture?: {
    enabled: boolean;
    baselineSucceeded: boolean;
    finalSucceeded: boolean;
  };
  resourceSampling?: {
    /** One-minute slots of the load window, and how many of them were measured. */
    attempts: number;
    succeeded: number;
    /** Rescued transient blips. A trace that the Metrics API was degrading. */
    retried?: number;
    /** Answers that repeated the last scrape, which is expected when polling (MYK9-3353). */
    repeatedScrapes?: number;
    /** Longest the sampler went without new counters. */
    longestGapMs?: number;
    failures: readonly ResourceSamplingFailure[];
  };
  /**
   * Connection probes stay zero-tolerance — any miss withholds the peak — but the
   * counts still travel with the observation so an operator can see how much of
   * the window was actually observed rather than inferring it from a bare NaN.
   */
  connectionSampling?: {
    attempts: number;
    succeeded: number;
    /** Why probes were missed, by kind (MYK9-3258). Absent in older artifacts. */
    failures?: readonly ConnectionSamplingFailure[];
    longestGapMs?: number;
  };
  /**
   * Share of resource / connection samples that landed, as first-class fields so
   * an operator reads coverage without dividing attempts. Below 80% on either the
   * run has NO VERDICT (see loadVerdict.ts).
   */
  resourceCoveragePercent?: number;
  connectionCoveragePercent?: number;
  /** Supabase CPU/IO per sample interval, diagnostic only (MYK9-126). */
  resourceSeries?: readonly PlatformResourceSample[];
  resourceSummary?: PlatformResourceSummary;
  /** Memory and swap read before load began (MYK9-3353). */
  preLoadMemory?: PlatformMemoryReading;
  /** Postgres-side activity and counter growth (MYK9-3229). */
  databaseActivity?: DatabaseActivityObservation;
  /** Memory, swap, CPU-versus-disk-wait and disk per sample interval (MYK9-3223). */
  pressureSeries?: readonly PlatformPressureSample[];
  pressureSummary?: PlatformPressureSummary;
}

export interface WorkflowFailureDetail {
  workload: LoadWorkloadKind;
  route: string;
  message: string;
  count: number;
}

export interface LoadObservation {
  concurrentSessions: number;
  ringsideSessions: number;
  sessionLifecycle: LoadSessionLifecycleObservation;
  generator: {
    shards: readonly GeneratorShardObservation[];
  };
  requestCount: number;
  /** Of `requestCount`, how many an API-level virtual user issued. */
  virtualUserRequestCount?: number;
  /**
   * Virtual-reader ticks dropped because the previous pass was still running. A
   * nonzero count means the target answered slower than the 60 s cadence and the
   * readers backed off as the app does, so the request count understates an
   * unthrottled load.
   */
  virtualUserSkippedPasses?: number;
  /**
   * The cadence mix of the API readers (MYK9-3027): runs on different mixes are
   * not comparable, so the evidence names it.
   */
  virtualUserCadenceMix?: VirtualUserCadenceMix;
  /** Of `requestCount`, how many came from a real browser context. */
  browserRequestCount?: number;
  failedRequestCount: number;
  /** Failed requests by HTTP status and PostgREST/Postgres error code. */
  apiErrorCounts?: readonly ApiErrorCount[];
  /** Browser request traffic per device and endpoint (MYK9-3229). Absent on older artifacts. */
  requestTraffic?: RequestTrafficObservation;
  workflowFailures: number;
  workflowFailureDetails: readonly WorkflowFailureDetail[];
  scoringWriteP95Ms: number;
  apiP95Ms: number;
  pageP95Ms: number;
  errorRate: number;
  throughputRps: number;
  availabilityPercent: number;
  scoringWriteAttempts: number;
  /**
   * Method-aware series (MYK9-3329): real save time without preflights or 304s. Evidence only; no
   * threshold reads it. Absent on older artifacts and when any shard lacks it.
   */
  writeSeries?: WriteSeriesObservation;
  serializationFailures: number;
  retryAttempts: number;
  retrySuccesses: number;
  exhaustedRetries: number;
  maxReplicationQueueDepth: number;
  finalReplicationQueueDepth: number;
  /** Writes parked as refused on devices after the drain (MYK9-3259). */
  parkedReplicationWrites: number;
  queueTelemetryFailures: number;
  expectedPersistedScores: number;
  persistedScores: number | null;
  persistenceFailures?: readonly PersistenceFailure[];
  /** One per shard that scored: verified, mismatch or incomplete, with each read attempt. */
  persistenceVerifications?: readonly PersistenceVerification[];
  platform?: PlatformObservation;
}

export interface LoadEvaluation {
  passed: boolean;
  /** `no-verdict` is never a pass: the job still fails, but not on a threshold. */
  verdict: LoadVerdict;
  /** Why telemetry coverage was too low to judge. Empty unless `no-verdict`. */
  noVerdictReasons: string[];
  /** Why the workload or targets are not the G9 contract. Never a pass, never a failure. */
  notComparableReasons: string[];
  gateEligible: boolean;
  informational: boolean;
  gate: LoadScenario['gate'];
  /** Every gating failure. A run passes only when this is empty. */
  failures: string[];
  /**
   * The subset of `failures` that says the measurements themselves cannot be trusted (lifecycle,
   * telemetry, generator evidence, restart, shard windows), as opposed to a performance miss. The
   * step series stops on any of these whatever its own relaxed thresholds say (MYK9-3026).
   */
  integrityFailures: string[];
  derived: {
    serializationFailureRate: number;
    generatorAttributionValid: boolean;
    saturatedGeneratorShards: readonly number[];
  };
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

export function evaluateLoadResult(
  scenario: LoadScenario,
  observation: LoadObservation,
  startMode?: LoadStartMode
): LoadEvaluation {
  const failures: string[] = [];
  const integrityFailures: string[] = [];
  const integrity = (message: string) => {
    failures.push(message);
    integrityFailures.push(message);
  };
  const expectedSessions = scenarioSessionCount(scenario);
  const expectedRingsideSessions = scenarioRingsideSessionCount(scenario);
  const lifecycle = observation.sessionLifecycle;
  const generatorAssessment = analyzeGeneratorEvidence(observation.generator?.shards);
  const lifecycleIntervalsValid = validLifecycleIntervals(lifecycle);

  if (observation.concurrentSessions !== expectedSessions) {
    failures.push(
      `Concurrent sessions ${observation.concurrentSessions} did not match ${expectedSessions}.`
    );
  }
  // Equality, not a floor. One scorer per ring means "at least N" is the wrong
  // shape: more ringside sessions than rings would put two scorers on a class
  // row, and fewer would leave a ring unjudged. Both are defects.
  if (
    observation.ringsideSessions !== scenario.targets.ringsideSessionsExact ||
    observation.ringsideSessions !== expectedRingsideSessions
  ) {
    failures.push(
      `Ringside sessions ${observation.ringsideSessions} did not equal the ring count ${scenario.targets.ringsideSessionsExact}.`
    );
  }
  if (
    !lifecycle ||
    !lifecycleIntervalsValid ||
    lifecycle.configuredSessions !== expectedSessions ||
    lifecycle.preparedSessions !== expectedSessions ||
    lifecycle.startedWorkflows !== expectedSessions ||
    lifecycle.completedWorkflows + lifecycle.failedWorkflows !== lifecycle.startedWorkflows ||
    lifecycle.failedWorkflows !== observation.workflowFailures ||
    lifecycle.configuredRingsideSessions !== expectedRingsideSessions ||
    lifecycle.preparedRingsideSessions !== expectedRingsideSessions ||
    lifecycle.startedRingsideWorkflows !== expectedRingsideSessions ||
    lifecycle.completedRingsideWorkflows + lifecycle.failedRingsideWorkflows !==
      lifecycle.startedRingsideWorkflows ||
    observation.concurrentSessions !== lifecycle.preparedSessions ||
    observation.ringsideSessions !== lifecycle.preparedRingsideSessions
  ) {
    integrity('Session lifecycle evidence was incomplete or inconsistent.');
  }
  // The 2026-11-17 contract metrics (MYK9-109). Each blocks a pass when it is
  // missing or misses, so no combination of the others can earn PASS or a
  // ceiling without them. Page p95 is informational and is not checked here.
  failures.push(...contractMetricFailures(scenario.targets, observation));
  if (
    !finite(observation.availabilityPercent) ||
    observation.availabilityPercent < scenario.targets.availabilityMin
  ) {
    failures.push('Availability target was not met.');
  }
  if (observation.finalReplicationQueueDepth !== 0) {
    failures.push('Replication queues did not drain to zero.');
  }
  // A parked write left the queue without reaching the server, so a drained
  // queue would otherwise hide it (MYK9-3259).
  if (observation.parkedReplicationWrites !== 0) {
    integrity('Writes were parked as refused on devices.');
  }
  if (observation.queueTelemetryFailures !== 0) {
    integrity('Replication queue telemetry was incomplete.');
  }
  for (const message of persistenceIntegrityFailures(observation)) integrity(message);

  const gateEligible = scenario.gate === 'G9' && !scenario.informational;
  // A scenario that is not the contract withholds PASS and the ceiling. A
  // reduced run (the `sessions` input) keeps gate G9 and all its diagnostics,
  // and reads NOT COMPARABLE rather than FAIL, so a real threshold miss on the
  // same run still reads FAIL and the ladder keeps its signal.
  const startReason =
    scenario.gate === 'G9'
      ? startMode === 'simultaneous'
        ? 'Configured simultaneous start is not comparable with the ramped G9 contract.'
        : simultaneousStartReason(scenario.rampUpMs, lifecycle?.activityIntervals)
      : undefined;
  const notComparableReasons =
    scenario.gate === 'G9'
      ? [...g9ContractMismatches(scenario), ...(startReason ? [startReason] : [])]
      : [];

  let coverageReasons: string[] = [];
  if (scenario.gate === 'G9') {
    const platform = observation.platform;
    coverageReasons = platform ? noVerdictReasons(platform) : [];
    const telemetryMissing =
      !platform ||
      !finite(platform.peakCpuPercent) ||
      !finite(platform.peakIoPercent) ||
      !finite(platform.peakConnections) ||
      !finite(platform.connectionCap) ||
      platform.peakCpuPercent < 0 ||
      platform.peakIoPercent < 0 ||
      platform.peakConnections < 0 ||
      platform.connectionCap <= 0 ||
      platform.statementDeltas.length === 0 ||
      (platform.resourceSampling !== undefined && platform.resourceSampling.succeeded <= 0);
    // A measured value that PROVES a breach fails the run whatever else is
    // missing; missing telemetry can only withhold a verdict, never earn a pass.
    // For connections the proof is a lower bound: the exact peak when every probe
    // landed, otherwise the highest peak the probes that did land observed. A lost
    // resource or connection sample therefore never hides a measured 61 of 60, and
    // a partial lower bound under the cap still cannot establish a pass (the
    // missing exact peak keeps `telemetryMissing` true).
    const capMeasured = !!platform && finite(platform.connectionCap) && platform.connectionCap > 0;
    const connectionLowerBound = !platform
      ? undefined
      : finite(platform.peakConnections) && platform.peakConnections >= 0
        ? platform.peakConnections
        : platform.observedPeakConnections;
    if (platform && capMeasured) {
      if (platform.connectionCap !== scenario.targets.databaseConnectionCap) {
        integrity('Verified database connection cap did not match the scenario.');
      } else if (
        connectionLowerBound !== undefined &&
        finite(connectionLowerBound) &&
        connectionLowerBound > platform.connectionCap
      ) {
        failures.push('Peak database connections exceeded the verified cap.');
      }
    }
    if (telemetryMissing && coverageReasons.length === 0) {
      integrity('Required platform telemetry was missing.');
    }
    if (!generatorAssessment.complete) {
      integrity('Required per-runner generator evidence was missing or incomplete.');
    } else if (generatorAssessment.saturatedShardIndexes.length > 0) {
      integrity(
        `Generator saturation made backend latency attribution invalid on runner shard(s): ${generatorAssessment.saturatedShardIndexes.join(', ')}.`
      );
    }
  }

  const serializationFailureRate =
    observation.scoringWriteAttempts > 0
      ? observation.serializationFailures / observation.scoringWriteAttempts
      : 0;

  return {
    passed:
      failures.length === 0 && coverageReasons.length === 0 && notComparableReasons.length === 0,
    verdict: verdictOf({ failures, noVerdictReasons: coverageReasons, notComparableReasons }),
    noVerdictReasons: coverageReasons,
    notComparableReasons,
    gateEligible,
    informational: scenario.informational,
    gate: scenario.gate,
    failures,
    integrityFailures,
    derived: {
      serializationFailureRate,
      generatorAttributionValid:
        generatorAssessment.complete && generatorAssessment.saturatedShardIndexes.length === 0,
      saturatedGeneratorShards: generatorAssessment.saturatedShardIndexes,
    },
  };
}

function validLifecycleIntervals(lifecycle: LoadSessionLifecycleObservation | undefined): boolean {
  if (!lifecycle || !Array.isArray(lifecycle.activityIntervals)) return false;
  const intervals = lifecycle.activityIntervals;
  const sequences = new Set(intervals.map(interval => interval.sequence));
  if (
    intervals.length !== lifecycle.startedWorkflows ||
    sequences.size !== intervals.length ||
    intervals.filter(interval => interval.ringside).length !== lifecycle.startedRingsideWorkflows ||
    intervals.some(
      interval =>
        !Number.isInteger(interval.sequence) ||
        !finite(interval.startedAtMs) ||
        !finite(interval.finishedAtMs) ||
        interval.finishedAtMs < interval.startedAtMs
    )
  ) {
    return false;
  }
  const peaks = calculatePeakActiveWorkflows(intervals);
  return (
    peaks.total === lifecycle.peakActiveWorkflows &&
    peaks.ringside === lifecycle.peakActiveRingsideWorkflows
  );
}

function analyzeGeneratorEvidence(shards: readonly GeneratorShardObservation[] | undefined): {
  complete: boolean;
  saturatedShardIndexes: number[];
} {
  if (!shards || shards.length !== DISTRIBUTED_G9_SHARD_COUNT) {
    return { complete: false, saturatedShardIndexes: [] };
  }
  const indexes = new Set(shards.map(shard => shard.shardIndex));
  if (
    indexes.size !== DISTRIBUTED_G9_SHARD_COUNT ||
    !Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => index).every(index =>
      indexes.has(index)
    )
  ) {
    return { complete: false, saturatedShardIndexes: [] };
  }
  let complete = true;
  const saturatedShardIndexes: number[] = [];
  for (const shard of shards) {
    const measurements = [
      shard.logicalCpuCount,
      shard.samplingDurationMs,
      shard.hostSampleCoveragePercent,
      shard.hostCpuP95Percent,
      shard.hostCpuPeakPercent,
      shard.hostMemoryPeakPercent,
      shard.hostLoad1mPeak,
      shard.eventLoopDelayP95Ms,
      shard.eventLoopDelayMaxMs,
      shard.browserControlP95Ms,
      shard.browserControlMaxMs,
      shard.browserControlAttemptCoveragePercent,
      shard.contextPreparationMs,
      shard.startHeadroomMs,
    ];
    const assessment = assessGeneratorShard(shard);
    if (
      !Number.isInteger(shard.logicalCpuCount) ||
      shard.logicalCpuCount <= 0 ||
      shard.sampleCount <= 0 ||
      shard.browserControlAttempts <= 0 ||
      shard.browserControlSamples < 0 ||
      shard.browserControlFailures < 0 ||
      measurements.some(value => !finite(value) || value < 0) ||
      shard.hostSampleCoveragePercent > 100 ||
      shard.browserControlAttemptCoveragePercent > 100 ||
      !assessment.complete
    ) {
      complete = false;
    }
    if (assessment.saturated) saturatedShardIndexes.push(shard.shardIndex);
  }
  return { complete, saturatedShardIndexes: saturatedShardIndexes.sort((a, b) => a - b) };
}

/**
 * Unknown is not lost (MYK9-3259): a shard whose reads never answered says
 * nothing about its scores, while a shard that read back fewer scored entries
 * than it wrote is a real gap. Both withhold PASS, under different words, so a
 * reader of the report knows which one to chase.
 */
export function persistenceIntegrityFailures(
  observation: Pick<
    LoadObservation,
    | 'expectedPersistedScores'
    | 'persistedScores'
    | 'persistenceFailures'
    | 'persistenceVerifications'
  >
): string[] {
  const messages: string[] = [];
  const verifications = observation.persistenceVerifications ?? [];
  const incomplete = verifications.filter(verification => verification.status === 'incomplete');
  const mismatched = verifications.filter(verification => verification.status === 'mismatch');
  if (incomplete.length > 0) {
    messages.push(
      `Persisted-score verification was incomplete on ${shardList(incomplete)}: persistence is unknown, not confirmed lost.`
    );
  }
  if (mismatched.length > 0) {
    const missing = mismatched.reduce(
      (total, verification) => total + (verification.expected - (verification.observed ?? 0)),
      0
    );
    messages.push(
      `Persisted scores were missing on the server: ${missing} expected score(s) not found on ${shardList(mismatched)}.`
    );
  }
  const totalsReconcile =
    Number.isSafeInteger(observation.persistedScores) &&
    observation.persistedScores === observation.expectedPersistedScores &&
    (observation.persistenceFailures?.length ?? 0) === 0;
  if (messages.length === 0 && !totalsReconcile) {
    // Artifacts written before per-shard verification, or totals that disagree
    // with the per-shard records: keep failing, without guessing which kind.
    messages.push('Persisted scoring results did not reconcile.');
  }
  return messages;
}

function shardList(verifications: readonly { shardIndex?: number }[]): string {
  const indexes = verifications
    .map(verification => verification.shardIndex)
    .filter((index): index is number => Number.isSafeInteger(index));
  if (indexes.length === 0) return `${verifications.length} shard(s)`;
  return `shard${indexes.length === 1 ? '' : 's'} ${[...new Set(indexes)].sort((a, b) => a - b).join(', ')}`;
}
