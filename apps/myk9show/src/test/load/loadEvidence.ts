import { describeWriteSeries } from './loadWriteSeries';
import {
  LOAD_WORKLOAD_KNOWN_GAPS,
  LOAD_WORKLOAD_PHASE,
  loadWorkloadVersion,
} from './loadWorkloadVersion';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LoadEvaluation, LoadObservation } from './loadEvaluation';
import { describeCadenceMix } from './loadVirtualUserCadenceMix';
import {
  scenarioRingsideSessionCount,
  scenarioSessionCount,
  type LoadScenario,
} from './loadScenario';
import type { ResolvedLoadTarget } from './loadTarget';
import { LOAD_SHOWS, LOAD_TOTAL_ENTRY_COUNT } from './loadFixture';
import { assessGeneratorShard } from './loadGeneratorSampler';
import { formatApiErrorCounts } from './loadErrorCodes';
import { verdictLabel } from './loadVerdict';
import { renderRequestTraffic } from './loadRequestTraffic';
import { renderStartDistribution, type LoadStartMode } from './loadStartDistribution';
import { renderDatabaseActivity } from './loadPlatformDatabase';
import { renderPreLoadMemory, renderPressureEvidence } from './loadPlatformPressure';
import { renderResourceEvidence } from './loadPlatformResources';
import { describePersistenceVerifications } from './loadPersistenceReport';
import { describePeakConnections, describeSamplingMisses } from './loadPlatformSamplingReport';
import { renderDatabaseCost } from './loadStatementCost';

/** The version a record carries, or an honest gap for one written before versions existed. */
export function describeWorkloadVersion(version: string | undefined): string {
  return version ?? 'not recorded (an older run)';
}

/** The earliest workflow start, so CPU/IO samples read as offsets into the load. */
function loadStartMs(
  intervals: readonly { startedAtMs: number }[] | undefined
): number | undefined {
  const starts = (intervals ?? []).map(interval => interval.startedAtMs).filter(Number.isFinite);
  return starts.length > 0 ? Math.min(...starts) : undefined;
}

/**
 * Peaks are now accepted at partial coverage, so a reader must be able to see
 * how much of the window a peak actually covers — otherwise an under-sampled
 * peak is indistinguishable from a complete one.
 */
function samplingCoverage(sampling?: { attempts: number; succeeded: number }): string {
  if (!sampling || sampling.attempts <= 0) return 'missing';
  return `${((sampling.succeeded / sampling.attempts) * 100).toFixed(1)}%`;
}

export type LoadEvidenceTarget = Pick<
  ResolvedLoadTarget,
  'mode' | 'projectRef' | 'computeTier' | 'gateEligible'
>;

export interface LoadRunEvidence {
  schemaVersion: 2;
  startMode?: LoadStartMode;
  generatedAt: string;
  target: {
    mode: ResolvedLoadTarget['mode'];
    projectRef: string;
    computeTier: string;
    gateEligible: boolean;
  };
  seedSize: typeof LOAD_TOTAL_ENTRY_COUNT;
  scenario: {
    id: LoadScenario['id'];
    browserBehaviorVersion: LoadScenario['browserBehaviorVersion'];
    durationMs: number;
    configuredSessions: number;
    configuredRingsideSessions: number;
  };
  /** The reader workload definition the run used; absent in records from before MYK9-3208. */
  workloadVersion?: string;
  supportedCeiling: string;
  observation: LoadObservation;
  evaluation: LoadEvaluation;
}

export function buildLoadEvidence(input: {
  target: LoadEvidenceTarget;
  scenario: LoadScenario;
  observation: LoadObservation;
  evaluation: LoadEvaluation;
  startMode?: LoadStartMode;
  generatedAt?: string;
  /**
   * MYK9-3244: the workload the shards recorded; null when they recorded none (an older run,
   * rendered as not recorded); this process's effective setting when omitted.
   */
  workloadVersion?: string | null;
}): LoadRunEvidence {
  const configuredRingsideSessions = scenarioRingsideSessionCount(input.scenario);
  return {
    startMode: input.startMode,
    schemaVersion: 2,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    target: {
      mode: input.target.mode,
      projectRef: input.target.projectRef,
      computeTier: input.target.computeTier,
      gateEligible: input.target.gateEligible,
    },
    seedSize: LOAD_TOTAL_ENTRY_COUNT,
    scenario: {
      id: input.scenario.id,
      browserBehaviorVersion: input.scenario.browserBehaviorVersion,
      durationMs: input.scenario.durationMs,
      configuredSessions: scenarioSessionCount(input.scenario),
      configuredRingsideSessions,
    },
    workloadVersion:
      input.workloadVersion === null ? undefined : (input.workloadVersion ?? loadWorkloadVersion()),
    supportedCeiling:
      // Fail closed: only a PASS with no gating failure, on a gate-eligible
      // scenario and target, states a ceiling (MYK9-109, 2026-11-17 contract).
      input.evaluation.passed &&
      input.evaluation.verdict === 'pass' &&
      input.evaluation.failures.length === 0 &&
      input.evaluation.gateEligible &&
      input.target.gateEligible
        ? // One scorer per ring across concurrent shows. "a show of N entries"
          // described a single-show fixture and would now understate the shape.
          `${configuredRingsideSessions} concurrent rings across ${LOAD_SHOWS.length} shows and ${LOAD_TOTAL_ENTRY_COUNT} entries`
        : 'Not established',
    observation: input.observation,
    evaluation: input.evaluation,
  };
}

function renderEvidenceDatabaseCost(evidence: LoadRunEvidence): string {
  const started = evidence.observation.sessionLifecycle.startedWorkflows;
  return renderDatabaseCost({
    platform: evidence.observation.platform,
    // Sessions that actually ran, falling back to the configured count for an older record.
    sessions: started > 0 ? started : evidence.scenario.configuredSessions,
    // The span the totals actually cover (baseline lead and drain included), not the workload's.
    windowMs: evidence.observation.platform?.statementWindowMs,
  });
}

export function renderLoadEvidenceMarkdown(evidence: LoadRunEvidence): string {
  const result = verdictLabel(evidence.evaluation.verdict);
  const noVerdict =
    evidence.evaluation.noVerdictReasons.length === 0
      ? ''
      : `- No verdict: ${evidence.evaluation.noVerdictReasons.join(' ')}\n`;
  const notComparable =
    evidence.evaluation.notComparableReasons.length === 0
      ? ''
      : `- Not comparable: ${evidence.evaluation.notComparableReasons.join(' ')}\n`;
  const failures =
    evidence.evaluation.failures.length === 0
      ? '- None'
      : evidence.evaluation.failures.map(failure => `- ${failure}`).join('\n');
  const platform = evidence.observation.platform;
  const lifecycle = evidence.observation.sessionLifecycle;
  const workflowFailures =
    evidence.observation.workflowFailureDetails.length === 0
      ? '- None'
      : evidence.observation.workflowFailureDetails
          .map(
            detail => `- ${detail.workload} ×${detail.count} — ${detail.message} (${detail.route})`
          )
          .join('\n');

  const generator = evidence.observation.generator.shards
    .map(shard => {
      const assessment = assessGeneratorShard(shard);
      const status = !assessment.complete
        ? 'INCOMPLETE'
        : assessment.saturated
          ? 'SATURATED'
          : 'HEALTHY';
      const reasons = assessment.reasons.length === 0 ? 'none' : assessment.reasons.join('; ');
      return `- Runner ${shard.shardIndex}: ${status} (${reasons})
  - Logical CPUs / duration: ${shard.logicalCpuCount} / ${shard.samplingDurationMs} ms
  - Sampling window: ${shard.samplingWindow ?? 'legacy / unspecified'}
  - CPU p95/peak: ${shard.hostCpuP95Percent} / ${shard.hostCpuPeakPercent}%
  - Memory peak / load-1m peak: ${shard.hostMemoryPeakPercent}% / ${shard.hostLoad1mPeak}
  - Event-loop p95/max: ${shard.eventLoopDelayP95Ms} / ${shard.eventLoopDelayMaxMs} ms
  - Browser control p95/max/attempts/failures: ${shard.browserControlP95Ms} / ${shard.browserControlMaxMs} ms / ${shard.browserControlAttempts} / ${shard.browserControlFailures}
  - Samples host/browser-success: ${shard.sampleCount} / ${shard.browserControlSamples}
  - Sampling coverage host/browser-attempt: ${shard.hostSampleCoveragePercent}% / ${shard.browserControlAttemptCoveragePercent}%
  - Context preparation / start headroom: ${shard.contextPreparationMs} / ${shard.startHeadroomMs} ms`;
    })
    .join('\n');

  return `# MYK9-109 / MYK9-126 load rehearsal evidence

- Result: ${result}
${noVerdict}${notComparable}- Generated: ${evidence.generatedAt}
- Target: ${evidence.target.mode} / ${evidence.target.projectRef}
- Compute tier: ${evidence.target.computeTier}
- Scenario: ${evidence.scenario.id}, ${evidence.scenario.durationMs} ms, ${evidence.scenario.configuredSessions} sessions
- Browser behavior: ${evidence.scenario.browserBehaviorVersion}
- Seed: ${evidence.seedSize} entries
- Supported ceiling: ${evidence.supportedCeiling}
- Prepared/open sessions: ${evidence.observation.concurrentSessions}
- Prepared/open ringside sessions: ${evidence.observation.ringsideSessions}
- Sessions configured/prepared/started/completed/failed/peak-active: ${lifecycle.configuredSessions} / ${lifecycle.preparedSessions} / ${lifecycle.startedWorkflows} / ${lifecycle.completedWorkflows} / ${lifecycle.failedWorkflows} / ${lifecycle.peakActiveWorkflows}
- Ringside configured/prepared/started/completed/failed/peak-active: ${lifecycle.configuredRingsideSessions} / ${lifecycle.preparedRingsideSessions} / ${lifecycle.startedRingsideWorkflows} / ${lifecycle.completedRingsideWorkflows} / ${lifecycle.failedRingsideWorkflows} / ${lifecycle.peakActiveRingsideWorkflows}
- Scoring/API p95: ${evidence.observation.scoringWriteP95Ms} / ${evidence.observation.apiP95Ms} ms (every response on the endpoint, preflights and 304s included; the contract metric)
- Method-aware series (browser requests, no preflights or 304s; informational, no threshold reads it): ${describeWriteSeries(evidence.observation.writeSeries)}
- Page p95 (informational, not gating; interpret with generator evidence): ${evidence.observation.pageP95Ms} ms
- Requests/failures/workflow failures: ${evidence.observation.requestCount} / ${evidence.observation.failedRequestCount} / ${evidence.observation.workflowFailures}
- Requests by generator (browser/API virtual user): ${evidence.observation.browserRequestCount ?? evidence.observation.requestCount} / ${evidence.observation.virtualUserRequestCount ?? 0} — an API virtual user issues the same requests but never paints, so it cannot catch a client-side rendering regression
- Workload version (never compare runs across versions as an app change): ${describeWorkloadVersion(evidence.workloadVersion)}; ${LOAD_WORKLOAD_PHASE}
- Not modelled by virtual readers: ${LOAD_WORKLOAD_KNOWN_GAPS.join('; ')}
- Virtual-reader cadence mix (never compare runs across different mixes): ${describeCadenceMix(evidence.observation.virtualUserCadenceMix)}
- Virtual-reader polls skipped (previous pass still running): ${evidence.observation.virtualUserSkippedPasses ?? 0}
- Error rate / throughput / availability: ${evidence.observation.errorRate} / ${evidence.observation.throughputRps} rps / ${evidence.observation.availabilityPercent}%
- SQLSTATE 40001: ${evidence.observation.serializationFailures} / ${evidence.observation.scoringWriteAttempts} (${evidence.evaluation.derived.serializationFailureRate})
- Retries attempted/succeeded/exhausted: ${evidence.observation.retryAttempts} / ${evidence.observation.retrySuccesses} / ${evidence.observation.exhaustedRetries}
- Replication queue max/final: ${evidence.observation.maxReplicationQueueDepth} / ${evidence.observation.finalReplicationQueueDepth}
- Writes parked as refused on devices: ${evidence.observation.parkedReplicationWrites}
- Replication queue telemetry failures: ${evidence.observation.queueTelemetryFailures}
- Persisted scores expected/observed: ${evidence.observation.expectedPersistedScores} / ${evidence.observation.persistedScores}
${describePersistenceVerifications(evidence.observation.persistenceVerifications)}- Platform CPU/IO peak: ${platform?.peakCpuPercent ?? 'missing'} / ${platform?.peakIoPercent ?? 'missing'}%
- Observed CPU/IO peak (lower bound; reported even when sampling was incomplete): ${platform?.observedPeakCpuPercent ?? 'missing'} / ${platform?.observedPeakIoPercent ?? 'missing'}%
- Observed connections peak (lower bound): ${platform?.observedPeakConnections ?? 'missing'}
- Database connections peak/cap: ${describePeakConnections(platform)} / ${platform?.connectionCap ?? 'missing'}
- Sampling coverage resource/connection: ${samplingCoverage(platform?.resourceSampling)} / ${samplingCoverage(platform?.connectionSampling)}
- Missed samples resource / connection: ${describeSamplingMisses(platform)}
- API errors by code (status): ${formatApiErrorCounts(evidence.observation.apiErrorCounts)}
- pg_stat_statements deltas: ${platform?.statementDeltas.length ?? 0}
- Scheduled/health-snapshot write deltas: ${platform?.scheduledWriteCapture ? (platform.scheduledWriteCapture.enabled ? ((platform.scheduledWriteDeltas?.map(delta => `${delta.source}=${delta.writes} ${delta.unit}`).join(', ') || '0') ?? 'missing') : 'disabled') : 'missing'}
- Backend-latency attribution from browser timings: ${evidence.evaluation.derived.generatorAttributionValid ? 'VALID' : 'INVALID — generator evidence was incomplete or saturated'}

## Generator evidence

${generator || '- Missing'}

## How sessions started

${renderSessionStarts(evidence)}

## Browser request traffic

${renderRequestTraffic(evidence.observation.requestTraffic)}

## Supabase CPU and IO

${renderResourceEvidence(platform?.resourceSeries, loadStartMs(lifecycle.activityIntervals))}

## Database activity

${renderDatabaseActivity(platform?.databaseActivity)}

## Memory, swap, disk wait and disk

${renderPreLoadMemory(platform?.preLoadMemory)}
${renderPressureEvidence(platform?.pressureSeries, loadStartMs(lifecycle.activityIntervals))}

${renderEvidenceDatabaseCost(evidence)}

## Workflow failure details

${workflowFailures}

## Failures

${failures}
`;
}

export function writeLoadEvidence(
  evidence: LoadRunEvidence,
  directory = process.env.LOAD_TEST_EVIDENCE_DIR ??
    resolve(process.cwd(), '../../openspec/changes/repair-load-rehearsal-harness/evidence')
): { jsonPath: string; markdownPath: string } {
  mkdirSync(directory, { recursive: true });
  const timestamp = evidence.generatedAt.replace(/[:.]/g, '-');
  const baseName = `${timestamp}-${evidence.scenario.id}`;
  const jsonPath = resolve(directory, `${baseName}.json`);
  const markdownPath = resolve(directory, `${baseName}.md`);
  writeFileSync(jsonPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  writeFileSync(markdownPath, renderLoadEvidenceMarkdown(evidence), 'utf8');
  return { jsonPath, markdownPath };
}

export function renderSessionStarts(evidence: LoadRunEvidence): string {
  const lifecycle = evidence.observation.sessionLifecycle;
  return [
    `- Configured start mode: ${evidence.startMode ?? 'not recorded'}`,
    renderStartDistribution(
      lifecycle?.activityIntervals,
      lifecycle && {
        configured: lifecycle.configuredSessions,
        prepared: lifecycle.preparedSessions,
      }
    ),
  ].join('\n');
}
