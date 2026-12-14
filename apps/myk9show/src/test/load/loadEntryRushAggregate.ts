/**
 * Entry-rush step aggregation and evidence (MYK9-3024, PR 3b). Pure, so vitest covers every refusal.
 *
 * Reads the shard artifacts every runner wrote (`loadEntryRushRun.ts`), refuses a set that is not
 * exactly one complete run of one step, and judges it with `evaluateRushStep` against the targets
 * from the issue. A step that cannot be proven complete fails; it is never skipped.
 */
import { RUSH_STEPS, type RushStep } from './loadEntryRush';
import type { PlatformObservation } from './loadEvaluation';
import { rushLedgerFingerprint, type RushReconcileReport } from './loadEntryRushReconcile';
import type { RushShardArtifact } from './loadEntryRushRun';
import {
  RUSH_TARGETS,
  evaluateRushStep,
  type RushStepEvaluation,
  type RushStepObservation,
} from './loadEntryRushScenario';

export interface RushStepResult {
  readonly runId: string;
  readonly step: RushStep;
  readonly computeTier: string;
  readonly shards: number;
  readonly sessionsPlanned: number;
  readonly sessionsEnded: number;
  readonly achievedArrivalsPerMinute: number;
  readonly plannedRampMs: number;
  readonly evaluation: RushStepEvaluation;
  /** Database CPU, connections and slow queries from the platform sampler, when it ran. */
  readonly platform: string[];
}

/** Refuses a set of artifacts that is not one complete run of one step. */
export function assertRushShardSet(artifacts: readonly RushShardArtifact[]): void {
  if (artifacts.length === 0) throw new Error('No entry-rush shard artifacts were found.');
  const [first] = artifacts;
  for (const artifact of artifacts) {
    if (artifact.schemaVersion !== 1) throw new Error('Unknown entry-rush artifact version.');
    if (artifact.runId !== first.runId) throw new Error('Shard artifacts are from different runs.');
    if (artifact.step !== first.step) throw new Error('Shard artifacts are from different steps.');
    if (artifact.startAtMs !== first.startAtMs || artifact.rampMs !== first.rampMs) {
      throw new Error('Shard artifacts do not share one start time and ramp.');
    }
    if (artifact.shard.count !== first.shard.count) {
      throw new Error('Shard artifacts disagree on the shard count.');
    }
  }
  const seen = new Set<number>();
  for (const artifact of artifacts) {
    const { index } = artifact.shard;
    if (!Number.isInteger(index) || index < 0 || index >= first.shard.count) {
      throw new Error(`Shard index ${index} is outside 0..${first.shard.count - 1}.`);
    }
    if (seen.has(index)) throw new Error(`Shard ${index} appears twice.`);
    seen.add(index);
  }
  if (seen.size !== first.shard.count) {
    const missing = Array.from({ length: first.shard.count }, (_, index) => index).filter(
      index => !seen.has(index)
    );
    throw new Error(`Missing entry-rush shards: ${missing.join(', ')}.`);
  }
}

/** Arrivals per minute over the span the flows actually started in (not the planned ramp). */
export function achievedArrivalsPerMinute(artifacts: readonly RushShardArtifact[]): number {
  const starts = artifacts.flatMap(artifact =>
    artifact.arrivals.map(arrival => arrival.startedAtMs)
  );
  if (starts.length < 2) return 0;
  const spanMs = Math.max(...starts) - Math.min(...starts);
  return spanMs <= 0 ? 0 : Math.round((starts.length / spanMs) * 60_000 * 10) / 10;
}

/** The reconciliation must have checked exactly these shards' ledgers, not another step's or run's. */
export function assertReconciliationMatches(
  artifacts: readonly RushShardArtifact[],
  reconciliation: RushReconcileReport
): void {
  const ledger = artifacts.flatMap(artifact => artifact.ledger);
  if (
    reconciliation.exhibitors !== ledger.length ||
    reconciliation.ledgerFingerprint !== rushLedgerFingerprint(ledger)
  ) {
    throw new Error(
      "The reconciliation report was not made from these shards' ledgers (another step, run, or a partial set)."
    );
  }
}

export function aggregateRushStep(
  artifacts: readonly RushShardArtifact[],
  reconciliation: RushReconcileReport,
  computeTier: string,
  platform: readonly string[] = []
): RushStepResult {
  assertRushShardSet(artifacts);
  const [first] = artifacts;
  assertReconciliationMatches(artifacts, reconciliation);
  const achieved = achievedArrivalsPerMinute(artifacts);
  const observation: RushStepObservation = {
    step: first.step,
    timings: artifacts.flatMap(artifact => artifact.timings),
    operations: artifacts.flatMap(artifact => artifact.operations),
    sessionsPlanned: artifacts.reduce((sum, artifact) => sum + artifact.sessionsPlanned, 0),
    sessionsEnded: artifacts.reduce((sum, artifact) => sum + artifact.sessionsEnded, 0),
    achievedArrivalsPerMinute: achieved,
    reconciliationViolations: reconciliation.violations,
  };
  const judged = evaluateRushStep(observation, RUSH_TARGETS);
  const failures = [...judged.failures];
  if (observation.sessionsPlanned !== first.step) {
    failures.push(
      `Shards planned ${observation.sessionsPlanned} exhibitors; step ${first.step} needs exactly ${first.step}.`
    );
  }
  const evaluation: RushStepEvaluation = { ...judged, failures, pass: failures.length === 0 };
  return {
    runId: first.runId,
    step: first.step,
    computeTier,
    shards: first.shard.count,
    sessionsPlanned: observation.sessionsPlanned,
    sessionsEnded: observation.sessionsEnded,
    achievedArrivalsPerMinute: achieved,
    plannedRampMs: first.rampMs,
    evaluation,
    platform: [...platform],
  };
}

/**
 * The highest step that passed with every lower step also passing, in step order: a series stops
 * at the first failure, so a pass above a failure is not evidence of capacity.
 */
export function highestPassingRushStep(results: readonly RushStepResult[]): RushStep | null {
  const steps = results.map(result => result.step);
  if (new Set(steps).size !== steps.length) {
    throw new Error(
      'More than one result for the same step: pass only the attempt that counts (a rerun replaces the failed one deliberately, never by input order).'
    );
  }
  if (new Set(results.map(result => result.computeTier)).size > 1) {
    throw new Error('Judge one compute tier at a time: the results span more than one tier.');
  }
  let best: RushStep | null = null;
  for (const step of RUSH_STEPS) {
    const result = results.find(candidate => candidate.step === step);
    if (!result || !result.evaluation.pass) break;
    best = step;
  }
  return best;
}

const ms = (value: number | null): string => (value === null ? 'no sample' : `${value} ms`);
const pct = (value: number | null): string =>
  value === null ? 'no sample' : `${(value * 100).toFixed(2)}%`;

/** Markdown for the job summary and the evidence file. */
export function renderRushEvidence(result: RushStepResult): string {
  const { evaluation } = result;
  const lines = [
    `## Entry rush: step ${result.step} on ${result.computeTier} (${evaluation.pass ? 'PASS' : 'FAIL'})`,
    '',
    `Run ${result.runId}. ${result.sessionsEnded} of ${result.sessionsPlanned} exhibitor flows ended across ${result.shards} runners.`,
    `Planned ramp ${Math.round(result.plannedRampMs / 1000)} s; achieved ${result.achievedArrivalsPerMinute} arrivals per minute.`,
    '',
    '| Measure | Observed | Target |',
    '| --- | --- | --- |',
    `| Page and form p95 | ${ms(evaluation.p95.page)} | under ${RUSH_TARGETS.pageP95Ms} ms |`,
    `| Entry submit p95 | ${ms(evaluation.p95.submit)} | under ${RUSH_TARGETS.submitP95Ms} ms |`,
    `| Checkout to confirmation p95 | ${ms(evaluation.p95.checkout)} | under ${RUSH_TARGETS.checkoutP95Ms} ms |`,
    `| Stripe page p95 (not judged) | ${ms(evaluation.p95.stripe)} | none |`,
    `| Read error rate | ${pct(evaluation.readErrorRate)} | under ${RUSH_TARGETS.readErrorRateMax * 100}% |`,
    `| Write error rate | ${pct(evaluation.writeErrorRate)} | under ${RUSH_TARGETS.writeErrorRateMax * 100}% |`,
    '',
  ];
  if (evaluation.failures.length > 0) {
    lines.push('Failures:', ...evaluation.failures.map(failure => `- ${failure}`), '');
  }
  if (result.platform.length > 0) {
    lines.push('Database (platform sampler):', ...result.platform.map(line => `- ${line}`), '');
  }
  return lines.join('\n');
}

/** Capacity for one compute tier from the saved results of every step attempted on it. */
export function renderRushCapacity(results: readonly RushStepResult[]): string {
  const best = highestPassingRushStep(results);
  const tier = results[0]?.computeTier ?? 'unknown';
  // A step above the first gap says nothing about capacity: name the gap instead of "none passed".
  const given = new Set(results.map(result => result.step));
  const top = Math.max(0, ...results.map(result => result.step));
  const missing = RUSH_STEPS.filter(step => step < top && !given.has(step));
  const rows = [...results]
    .sort((left, right) => left.step - right.step)
    .map(result => `| ${result.step} | ${result.evaluation.pass ? 'pass' : 'FAIL'} |`);
  return [
    `## Entry rush capacity on ${tier}`,
    '',
    best === null
      ? 'No step has been proven: either none passed or the lowest step was not run.'
      : `Highest step that passed with every lower step also passing: ${best} exhibitors.`,
    ...(missing.length > 0
      ? [
          '',
          `Missing results for step ${missing.join(', ')}: capacity above the first gap is not stated until every lower step has been run.`,
        ]
      : []),
    '',
    '| Step | Result |',
    '| --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

const SLOWEST_STATEMENTS = 5;

/** Database lines for the evidence; says plainly when the sampler gave nothing usable. */
export function rushPlatformLines(
  platform: PlatformObservation | undefined,
  unavailableReason = 'the sampler artifact was missing or did not match this run'
): string[] {
  if (!platform) return [`Database telemetry unavailable: ${unavailableReason}.`];
  // A single missed probe makes the sampler's own peak NaN but keeps what it did observe.
  const peak = (value: number, observed: number | undefined, unit: string): string => {
    if (Number.isFinite(value)) return `${value}${unit}`;
    return observed !== undefined && Number.isFinite(observed)
      ? `observed ${observed}${unit} (some probes missed)`
      : 'not sampled';
  };
  const slowest = [...platform.statementDeltas]
    .sort((left, right) => right.totalExecTimeMs - left.totalExecTimeMs)
    .slice(0, SLOWEST_STATEMENTS)
    .map(
      delta =>
        `Statement ${delta.queryId}: ${delta.calls} calls, mean ${Math.round(delta.meanExecTimeMs * 10) / 10} ms, total ${Math.round(delta.totalExecTimeMs)} ms`
    );
  return [
    `Peak CPU ${peak(platform.peakCpuPercent, platform.observedPeakCpuPercent, '%')}`,
    `Peak IO ${peak(platform.peakIoPercent, platform.observedPeakIoPercent, '%')}`,
    `Peak connections ${peak(platform.peakConnections, platform.observedPeakConnections, '')}`,
    ...(slowest.length > 0 ? slowest : ['No statement deltas were captured.']),
  ];
}
