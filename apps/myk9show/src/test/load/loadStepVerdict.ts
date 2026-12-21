import { NO_ERROR_CODE } from './loadErrorCodes';
import {
  persistenceIntegrityFailures,
  type LoadEvaluation,
  type LoadObservation,
} from './loadEvaluation';

/**
 * Pass criteria for one step of the Micro step series (MYK9-3026), set with the
 * owner on 2026-12-14. They are deliberately looser than the G9 contract (API
 * p95 under 200 ms): the series asks "how many users can this compute size carry
 * without visible trouble", not "does it meet the launch contract". A step that
 * misses any one stops the series; the last passing step is the answer.
 */
export const STEP_CRITERIA = Object.freeze({
  /** Under 1% of requests fail. */
  errorRateMax: 0.01,
  /** Slowest 5% of API calls and of scoring saves under 1 second. */
  apiP95MaxMs: 1000,
  scoringWriteP95MaxMs: 1000,
  /** Database CPU peak under 80%. */
  peakCpuMaxPercent: 80,
  /** At least 95% of started workflows (sessions' jobs) finish. */
  workflowCompletionMin: 0.95,
});

/** Postgres statement timeout, which PostgREST reports as HTTP 500 / 57014. */
const STATEMENT_TIMEOUT_CODE = '57014';

export interface StepVerdict {
  readonly passed: boolean;
  readonly failures: readonly string[];
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * Judges one run's observation. A missing or non-finite number is a miss, never a
 * pass: an unmeasured step must not extend the confident level.
 */
export function evaluateStepVerdict(
  observation: Pick<
    LoadObservation,
    | 'requestCount'
    | 'failedRequestCount'
    | 'apiP95Ms'
    | 'scoringWriteP95Ms'
    | 'platform'
    | 'apiErrorCounts'
    | 'sessionLifecycle'
    | 'finalReplicationQueueDepth'
    | 'parkedReplicationWrites'
    | 'queueTelemetryFailures'
    | 'expectedPersistedScores'
    | 'persistedScores'
    | 'persistenceFailures'
    | 'persistenceVerifications'
  >,
  evaluation?: Pick<LoadEvaluation, 'verdict' | 'noVerdictReasons' | 'integrityFailures'>
): StepVerdict {
  const failures: string[] = [];
  const { apiP95Ms, scoringWriteP95Ms } = observation;

  // The G9 evaluator already refuses to judge a run whose telemetry coverage is too thin (for
  // example a sampler outage that leaves one lucky CPU sample). A step the evaluator would not
  // judge must not extend the confident level either.
  if (!evaluation) {
    failures.push('Evidence carries no evaluation, so telemetry coverage cannot be confirmed.');
  } else if (evaluation.verdict === 'no-verdict' || evaluation.noVerdictReasons.length > 0) {
    // Reasons are checked on their own: the G9 label prefers `fail` over `no-verdict`, so a run
    // with thin telemetry that also misses a stricter G9 threshold reads as plain `fail`.
    failures.push(
      `Telemetry coverage was too thin to judge: ${evaluation.noVerdictReasons.join(' ') || 'no reason given'}`
    );
  }

  // Evidence-integrity failures (restart, missing telemetry, divergent shard windows, incomplete
  // lifecycle) invalidate the numbers whatever they look like, so they stop the series on their
  // own. Missing field (older evidence) is treated as unverifiable.
  if (evaluation) {
    if (!Array.isArray(evaluation.integrityFailures)) {
      failures.push('Evidence does not say whether the measurements were valid.');
    } else if (evaluation.integrityFailures.length > 0) {
      failures.push(`Measurements were not valid: ${evaluation.integrityFailures.join(' ')}`);
    }
  }

  // A write still unsent, parked as refused, or unreadable means a judge's score may be in flight.
  // The G9 evaluator files a non-zero queue depth as a plain failure, not an integrity failure,
  // so the step judges drainage itself. Missing or non-finite is a miss, never zero (MYK9-3332).
  for (const [label, value] of [
    ['Final replication queue depth', observation.finalReplicationQueueDepth],
    ['Parked writes', observation.parkedReplicationWrites],
    ['Queue telemetry failures', observation.queueTelemetryFailures],
  ] as const) {
    if (!finite(value)) {
      failures.push(`${label} is missing, so drainage cannot be confirmed.`);
    } else if (value !== 0) {
      failures.push(`${label} was ${value}, not zero: writes were still unsent or refused.`);
    }
  }
  for (const message of persistenceIntegrityFailures(observation)) failures.push(message);

  // Requests only: the aggregate errorRate also counts failed workflows, which this series
  // judges separately through completion, so a workflow failure must not fail this criterion.
  const { requestCount, failedRequestCount } = observation;
  const errorRate =
    finite(requestCount) && requestCount > 0 && finite(failedRequestCount)
      ? failedRequestCount / requestCount
      : Number.NaN;
  if (!finite(errorRate) || !(errorRate < STEP_CRITERIA.errorRateMax)) {
    failures.push(
      `Error rate ${finite(errorRate) ? `${(errorRate * 100).toFixed(2)}%` : 'missing'} was not under ${STEP_CRITERIA.errorRateMax * 100}%.`
    );
  }
  if (!finite(apiP95Ms) || !(apiP95Ms < STEP_CRITERIA.apiP95MaxMs)) {
    failures.push(
      `API p95 ${finite(apiP95Ms) ? `${Math.round(apiP95Ms)} ms` : 'missing'} was not under ${STEP_CRITERIA.apiP95MaxMs} ms.`
    );
  }
  if (!finite(scoringWriteP95Ms) || !(scoringWriteP95Ms < STEP_CRITERIA.scoringWriteP95MaxMs)) {
    failures.push(
      `Scoring-write p95 ${finite(scoringWriteP95Ms) ? `${Math.round(scoringWriteP95Ms)} ms` : 'missing'} was not under ${STEP_CRITERIA.scoringWriteP95MaxMs} ms.`
    );
  }

  const peakCpu = observation.platform?.peakCpuPercent;
  if (!finite(peakCpu) || !(peakCpu < STEP_CRITERIA.peakCpuMaxPercent)) {
    failures.push(
      `Database CPU peak ${finite(peakCpu) ? `${peakCpu.toFixed(1)}%` : 'missing'} was not under ${STEP_CRITERIA.peakCpuMaxPercent}%.`
    );
  }

  // Absent evidence is a miss, not zero timeouts.
  if (!Array.isArray(observation.apiErrorCounts)) {
    failures.push('Error-code evidence is missing, so statement timeouts cannot be ruled out.');
  }
  const timeouts = (observation.apiErrorCounts ?? [])
    .filter(entry => entry.code === STATEMENT_TIMEOUT_CODE)
    .reduce((sum, entry) => sum + entry.count, 0);
  // An HTTP 5xx whose body carried no readable code could have been a statement timeout, so it
  // cannot be counted as zero timeouts.
  const unreadable = (observation.apiErrorCounts ?? [])
    .filter(entry => entry.status >= 500 && entry.code === NO_ERROR_CODE)
    .reduce((sum, entry) => sum + entry.count, 0);
  if (unreadable > 0) {
    failures.push(
      `${unreadable} server error${unreadable === 1 ? '' : 's'} had no readable error code, so a statement timeout cannot be ruled out.`
    );
  }
  if (timeouts > 0) {
    failures.push(`${timeouts} statement timeout${timeouts === 1 ? '' : 's'} (57014) occurred.`);
  }

  const { startedWorkflows, completedWorkflows } = observation.sessionLifecycle ?? {};
  const completion =
    finite(startedWorkflows) && finite(completedWorkflows) && startedWorkflows > 0
      ? completedWorkflows / startedWorkflows
      : undefined;
  if (completion === undefined || !(completion >= STEP_CRITERIA.workflowCompletionMin)) {
    failures.push(
      `Workflow completion ${completion === undefined ? 'missing' : `${(completion * 100).toFixed(1)}%`} was under ${STEP_CRITERIA.workflowCompletionMin * 100}%.`
    );
  }

  return { passed: failures.length === 0, failures };
}
