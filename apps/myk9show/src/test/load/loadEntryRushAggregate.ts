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
  RUSH_RELEASE_SPREAD_MAX_MS,
  RUSH_TARGETS,
  evaluateRushStep,
  type RushArrivalMode,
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
  /** MYK9-3244: whether the app was built with the class bundle on (absent on older runs). */
  readonly classBundle?: boolean;
  /** MYK9-3203 (absent on older runs: `ramp`). */
  readonly arrival?: RushArrivalMode;
  /** Together only: how many were on the show page at the start, and the latest release after it. */
  readonly together?: { readonly ready: number; readonly releaseSpreadMs: number };
  /** MYK9-3200: database time, total and per session, when the sampler recorded it. */
  readonly databaseCost?: string;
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
    if ((artifact.classBundle ?? false) !== (first.classBundle ?? false)) {
      throw new Error('Shard artifacts mix class bundle on and off.');
    }
    if ((artifact.arrival ?? 'ramp') !== (first.arrival ?? 'ramp')) {
      throw new Error('Shard artifacts mix ramp and together arrivals.');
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

/** Together arrivals: who was waiting at the start, and how long after it the last one left. */
function togetherRelease(artifacts: readonly RushShardArtifact[]) {
  const arrivals = artifacts.flatMap(artifact => artifact.arrivals);
  const ready = arrivals.filter(arrival => arrival.ready === true);
  return {
    ready: ready.length,
    releaseSpreadMs: Math.max(0, ...ready.map(a => a.startedAtMs - a.plannedAtMs)),
  };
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
  platform: readonly string[] = [],
  databaseCost?: string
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
  const arrival = first.arrival ?? 'ramp';
  const together = arrival === 'together' ? togetherRelease(artifacts) : undefined;
  if (together && together.ready !== first.step) {
    failures.push(
      `Only ${together.ready} of ${first.step} exhibitors were signed in and on the show page at the start.`
    );
  }
  if (together && together.releaseSpreadMs > RUSH_RELEASE_SPREAD_MAX_MS) {
    failures.push(
      `The last exhibitor was released ${together.releaseSpreadMs} ms after the start; together means within ${RUSH_RELEASE_SPREAD_MAX_MS} ms.`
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
    classBundle: first.classBundle ?? false,
    arrival,
    ...(together ? { together } : {}),
    ...(databaseCost ? { databaseCost } : {}),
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
  if (new Set(results.map(result => result.classBundle ?? false)).size > 1) {
    throw new Error('Judge one app build at a time: the results mix class bundle on and off.');
  }
  if (new Set(results.map(result => result.arrival ?? 'ramp')).size > 1) {
    throw new Error('Judge one arrival pattern at a time: the results mix ramp and together.');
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
    result.together
      ? `Arrived together: ${result.together.ready} of ${result.sessionsPlanned} signed in and waiting on the show page; the last was released ${result.together.releaseSpreadMs} ms after the start. Times and errors count from the release.`
      : `Planned ramp ${Math.round(result.plannedRampMs / 1000)} s; achieved ${result.achievedArrivalsPerMinute} arrivals per minute.`,
    `App build: class bundle ${result.classBundle ? 'on' : 'off'}.`,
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
  if (result.databaseCost) lines.push(result.databaseCost, '');
  return lines.join('\n');
}

/**
 * Capacity for one compute tier from the saved results of every step attempted on it. The report
 * states facts only: every step's own result (pass, FAIL, or not run) and the highest step proven,
 * which needs that step and every lower one to have passed. It never guesses why nothing is proven.
 */
export function renderRushCapacity(results: readonly RushStepResult[]): string {
  const best = highestPassingRushStep(results);
  const tier = results[0]?.computeTier ?? 'unknown';
  const together = results[0]?.arrival === 'together' ? ', arriving together' : '';
  const byStep = new Map(results.map(result => [result.step, result]));
  const rows = RUSH_STEPS.map(step => {
    const result = byStep.get(step);
    const state = result ? (result.evaluation.pass ? 'pass' : 'FAIL') : 'not run';
    return `| ${step} | ${state} |`;
  });
  return [
    `## Entry rush capacity on ${tier}${together}`,
    '',
    best === null
      ? 'Highest step proven: none (a step is proven only when it and every lower step passed).'
      : `Highest step proven: ${best} exhibitors (it and every lower step passed).`,
    '',
    '| Step | Result |',
    '| --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

const SLOWEST_STATEMENTS = 5;

/** MYK9-3203 asks for this beside the targets; it is reported, never judged. */
export const RUSH_CPU_HEADROOM_GOAL = 'goal: at least 20% on Micro at 50';

function cpuHeadroomLine(platform: PlatformObservation): string {
  const percent = (value: number) => Math.round((100 - value) * 10) / 10;
  if (Number.isFinite(platform.peakCpuPercent)) {
    return `CPU headroom ${percent(platform.peakCpuPercent)}% at the peak (${RUSH_CPU_HEADROOM_GOAL})`;
  }
  const seen = platform.observedPeakCpuPercent;
  if (seen !== undefined && Number.isFinite(seen)) {
    // A missed probe can hide a higher peak, so this is a ceiling on the headroom.
    return `CPU headroom no verdict, at most ${percent(seen)}% (${RUSH_CPU_HEADROOM_GOAL})`;
  }
  return `CPU headroom not sampled (${RUSH_CPU_HEADROOM_GOAL})`;
}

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
    cpuHeadroomLine(platform),
    `Peak IO ${peak(platform.peakIoPercent, platform.observedPeakIoPercent, '%')}`,
    `Peak connections ${peak(platform.peakConnections, platform.observedPeakConnections, '')}`,
    ...(slowest.length > 0 ? slowest : ['No statement deltas were captured.']),
  ];
}
