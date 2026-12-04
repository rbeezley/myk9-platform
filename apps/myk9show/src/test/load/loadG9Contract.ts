import {
  scenarioRingsideSessionCount,
  scenarioSessionCount,
  type LoadScenario,
} from './loadScenario';

/**
 * The G9 acceptance contract, as the owner set it on 2026-11-17 (MYK9-109).
 *
 * The workload is the Normal scenario: 358 sessions, 20 of them scoring. Runs at
 * the earlier 100-session / 55-ringside topology are "not comparable", not
 * failed. Throughput, API p95, scoring-write p95 and error rate block a pass;
 * page-load p95 is informational.
 *
 * Changing any value here is a contract change and needs a recorded owner
 * decision, not a code review.
 */
export const G9_CONTRACT = Object.freeze({
  decidedOn: '2026-11-17',
  totalSessions: 358,
  scoringSessions: 20,
  throughputMinRps: 50,
  apiP95MaxMs: 200,
  scoringWriteP95MaxMs: 200,
  errorRateMax: 0.05,
});

export interface ContractMetrics {
  readonly apiP95Ms: number;
  readonly scoringWriteP95Ms: number;
  readonly throughputRps: number;
  readonly errorRate: number;
}

/**
 * The blocking metrics, each failing when it is missing OR misses its target.
 *
 * Missing is a miss: a non-finite value (no samples, or the null a JSON round
 * trip makes of Infinity) fails exactly like a value past its limit. The limits
 * are strict, as the owner wrote them: p95 "under 200 ms", errors "under 5%",
 * throughput "at least 50 req/s".
 */
export function contractMetricFailures(
  targets: Pick<
    LoadScenario['targets'],
    'apiP95Ms' | 'scoringWriteP95Ms' | 'throughputMin' | 'errorRateMax'
  >,
  observed: ContractMetrics
): string[] {
  const failures: string[] = [];
  const under = (value: number, limit: number) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < limit;
  if (!under(observed.apiP95Ms, targets.apiP95Ms)) {
    failures.push(
      `API p95 ${shown(observed.apiP95Ms, ' ms')} was missing or not under ${targets.apiP95Ms} ms.`
    );
  }
  if (!under(observed.scoringWriteP95Ms, targets.scoringWriteP95Ms)) {
    failures.push(
      `Scoring-write p95 ${shown(observed.scoringWriteP95Ms, ' ms')} was missing or not under ${targets.scoringWriteP95Ms} ms.`
    );
  }
  if (
    typeof observed.throughputRps !== 'number' ||
    !Number.isFinite(observed.throughputRps) ||
    observed.throughputRps < targets.throughputMin
  ) {
    failures.push(
      `Throughput ${shown(observed.throughputRps, ' req/s')} was missing or under ${targets.throughputMin} req/s.`
    );
  }
  if (!under(observed.errorRate, targets.errorRateMax)) {
    failures.push(
      `Error rate ${shown(observed.errorRate, '')} was missing or not under ${targets.errorRateMax}.`
    );
  }
  return failures;
}

function shown(value: number, unit: string): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value}${unit}` : '(missing)';
}

/**
 * Why a gate-eligible scenario is not the contract's workload or targets.
 *
 * A run of any other shape can still be informative, but it cannot claim the G9
 * gate or a ceiling: its numbers are not comparable with the contract.
 */
export function g9ContractMismatches(scenario: LoadScenario): string[] {
  const mismatches: string[] = [];
  const total = scenarioSessionCount(scenario);
  const scoring = scenarioRingsideSessionCount(scenario);
  if (total !== G9_CONTRACT.totalSessions || scoring !== G9_CONTRACT.scoringSessions) {
    mismatches.push(
      `Workload ${total} total / ${scoring} scoring sessions is not comparable with the ${G9_CONTRACT.decidedOn} G9 contract (${G9_CONTRACT.totalSessions} / ${G9_CONTRACT.scoringSessions}).`
    );
  }
  const targets = scenario.targets;
  // Written as negated "at least as strict" checks so a NaN or missing target
  // counts as looser, never as matching the contract.
  if (
    !(targets.throughputMin >= G9_CONTRACT.throughputMinRps) ||
    !(targets.apiP95Ms <= G9_CONTRACT.apiP95MaxMs) ||
    !(targets.scoringWriteP95Ms <= G9_CONTRACT.scoringWriteP95MaxMs) ||
    !(targets.errorRateMax <= G9_CONTRACT.errorRateMax)
  ) {
    mismatches.push(
      `Scenario targets are looser than the ${G9_CONTRACT.decidedOn} G9 contract (≥${G9_CONTRACT.throughputMinRps} req/s, API and scoring p95 under ${G9_CONTRACT.apiP95MaxMs} ms, errors under ${G9_CONTRACT.errorRateMax * 100}%).`
    );
  }
  return mismatches;
}
