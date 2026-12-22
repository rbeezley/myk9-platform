/**
 * Entry-opening rush scenario (MYK9-3024, docs/plan-entry-rush-load-test.md, PR 2 of 3).
 *
 * Pure planning and judging for the rush: which classes each exhibitor's dogs enter, when each
 * exhibitor arrives, which runner drives them, and whether a step met its targets. The browser
 * driver (loadEntryRushExhibitor.ts) and reconciliation (loadEntryRushReconcile.ts) feed it.
 */
import {
  RUSH_CLASSES,
  RUSH_STEPS,
  planRushExhibitor,
  rushClassId,
  type RushExhibitorPlan,
  type RushStep,
} from './loadEntryRush';

/** The issue's targets, confirmed by the owner (2026-12-14). */
export interface RushTargets {
  /** Show page and entry-form interactions, p95. */
  readonly pageP95Ms: number;
  /** Entry submit (wizard Pay until Stripe's page, or the waitlist-only result), p95. */
  readonly submitP95Ms: number;
  /** Checkout start to confirmation, Stripe's own page time excluded, p95. */
  readonly checkoutP95Ms: number;
  readonly readErrorRateMax: number;
  readonly writeErrorRateMax: number;
}

export const RUSH_TARGETS: RushTargets = Object.freeze({
  pageP95Ms: 2_000,
  submitP95Ms: 4_000,
  checkoutP95Ms: 8_000,
  readErrorRateMax: 0.01,
  writeErrorRateMax: 0.005,
});

/**
 * How long each step's arrivals are spread over. Real browsers only: about seven contexts per
 * runner on sixteen runners, so the larger steps arrive over a longer window and the report states
 * the arrival rate actually achieved (owner decision, 2026-12-14).
 */
export const RUSH_RAMP_MS: Readonly<Record<RushStep, number>> = Object.freeze({
  50: 120_000,
  100: 150_000,
  200: 180_000,
  300: 300_000,
  400: 360_000,
});

/** `together` (MYK9-3203) releases every signed-in exhibitor at the same instant. */
export type RushArrivalMode = 'ramp' | 'together';

/** "At the same second": a later release than this is not the run that was asked for. */
export const RUSH_RELEASE_SPREAD_MAX_MS = 1_000;

/** Browser contexts one runner holds at once; an arrival past it waits and the wait is recorded. */
export const RUSH_MAX_CONTEXTS_PER_RUNNER = 7;

export function assertRushStep(step: number): asserts step is RushStep {
  if (!(RUSH_STEPS as readonly number[]).includes(step)) {
    throw new RangeError(`Rush step must be one of ${RUSH_STEPS.join(', ')}; received ${step}.`);
  }
}

const LIMITED_CLASS_NUMBERS: readonly number[] = RUSH_CLASSES.filter(
  c => c.maxEntries !== null
).map(c => c.number);
const OPEN_CLASS_NUMBERS: readonly number[] = RUSH_CLASSES.filter(c => c.maxEntries === null).map(
  c => c.number
);

/**
 * Each dog enters one limited class and one open class: "a few classes", and every dog races for
 * a limited slot, so both 40-entry classes overflow at every step from 100 up (and very likely at
 * 50). Alternation by exhibitor and dog spreads the demand evenly across both limited classes.
 */
export function rushClassNumbersForDog(exhibitorNumber: number, dogIndex: number): number[] {
  const turn = exhibitorNumber + dogIndex;
  return [
    LIMITED_CLASS_NUMBERS[turn % LIMITED_CLASS_NUMBERS.length],
    OPEN_CLASS_NUMBERS[turn % OPEN_CLASS_NUMBERS.length],
  ];
}

export interface RushLinePlan {
  readonly dogId: string;
  readonly classId: string;
  readonly limited: boolean;
}

export interface RushSessionPlan {
  readonly exhibitor: RushExhibitorPlan;
  /** Arrival, from the run's shared start. */
  readonly arrivalOffsetMs: number;
  readonly lines: readonly RushLinePlan[];
}

export function rushLinesFor(exhibitor: RushExhibitorPlan): RushLinePlan[] {
  return exhibitor.dogs.flatMap((dog, index) =>
    rushClassNumbersForDog(exhibitor.number, index + 1).map(classNumber => ({
      dogId: dog.id,
      classId: rushClassId(classNumber),
      limited: LIMITED_CLASS_NUMBERS.includes(classNumber),
    }))
  );
}

/** Evenly spaced arrivals over the step's ramp: exhibitor 1 at 0, the last just before the end. */
export function rushArrivalOffsetMs(exhibitorNumber: number, step: RushStep): number {
  assertRushStep(step);
  if (!Number.isInteger(exhibitorNumber) || exhibitorNumber < 1 || exhibitorNumber > step) {
    throw new RangeError(`Exhibitor ${exhibitorNumber} is outside step ${step}.`);
  }
  return Math.floor((RUSH_RAMP_MS[step] * (exhibitorNumber - 1)) / step);
}

export interface RushShard {
  readonly index: number;
  readonly count: number;
}

/** Round-robin, so every runner's arrivals are spread across the whole ramp. */
export function planRushShard(step: number, shard: RushShard): RushSessionPlan[] {
  assertRushStep(step);
  if (
    !Number.isInteger(shard.count) ||
    shard.count < 1 ||
    !Number.isInteger(shard.index) ||
    shard.index < 0 ||
    shard.index >= shard.count
  ) {
    throw new RangeError(`Invalid rush shard ${shard.index} of ${shard.count}.`);
  }
  const plans: RushSessionPlan[] = [];
  for (let number = shard.index + 1; number <= step; number += shard.count) {
    const exhibitor = planRushExhibitor(number);
    plans.push({
      exhibitor,
      arrivalOffsetMs: rushArrivalOffsetMs(number, step),
      lines: rushLinesFor(exhibitor),
    });
  }
  return plans;
}

// ── Judging a step ────────────────────────────────────────────────────────────

export type RushTimingKind = 'page' | 'submit' | 'checkout' | 'stripe';
export type RushOperationKind = 'read' | 'write';

export interface RushTiming {
  readonly kind: RushTimingKind;
  readonly label: string;
  readonly ms: number;
}

export interface RushOperation {
  readonly kind: RushOperationKind;
  readonly label: string;
  readonly ok: boolean;
}

export interface RushStepObservation {
  readonly step: RushStep;
  readonly timings: readonly RushTiming[];
  readonly operations: readonly RushOperation[];
  readonly sessionsPlanned: number;
  /**
   * Exhibitors whose flow reached an end, done or failed. A failed flow is already counted in the
   * operations; one that never ended (the runner lost it) is a harness failure, not an error rate.
   */
  readonly sessionsEnded: number;
  /** Arrivals over the measured window, per minute (states the real rate, not the planned one). */
  readonly achievedArrivalsPerMinute: number;
  /** From loadEntryRushReconcile.ts; every entry is a failure. */
  readonly reconciliationViolations: readonly string[];
}

/** Nearest-rank p95; null when there is no sample. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export interface RushStepEvaluation {
  readonly pass: boolean;
  readonly failures: readonly string[];
  readonly p95: Readonly<Record<RushTimingKind, number | null>>;
  readonly readErrorRate: number | null;
  readonly writeErrorRate: number | null;
}

function errorRate(operations: readonly RushOperation[], kind: RushOperationKind): number | null {
  const ofKind = operations.filter(operation => operation.kind === kind);
  if (ofKind.length === 0) return null;
  return ofKind.filter(operation => !operation.ok).length / ofKind.length;
}

/**
 * A step passes only when every target holds (each is "under": a value exactly at it fails), every planned exhibitor's flow ended, and
 * reconciliation found nothing. A missing sample is a failure, never a pass: a step whose
 * checkouts all failed before timing must not read as fast.
 */
export function evaluateRushStep(
  observation: RushStepObservation,
  targets: RushTargets = RUSH_TARGETS
): RushStepEvaluation {
  const failures: string[] = [];
  const p95 = {} as Record<RushTimingKind, number | null>;
  for (const kind of ['page', 'submit', 'checkout', 'stripe'] as const) {
    p95[kind] = percentile(
      observation.timings.filter(timing => timing.kind === kind).map(timing => timing.ms),
      95
    );
  }
  const limits: [RushTimingKind, number][] = [
    ['page', targets.pageP95Ms],
    ['submit', targets.submitP95Ms],
    ['checkout', targets.checkoutP95Ms],
  ];
  for (const [kind, limit] of limits) {
    const value = p95[kind];
    if (value === null) failures.push(`No ${kind} timings were recorded.`);
    else if (value >= limit) failures.push(`${kind} p95 ${value} ms is not under ${limit} ms.`);
  }

  const readErrorRate = errorRate(observation.operations, 'read');
  const writeErrorRate = errorRate(observation.operations, 'write');
  if (readErrorRate === null) failures.push('No read operations were recorded.');
  else if (readErrorRate >= targets.readErrorRateMax) {
    failures.push(`Read error rate ${(readErrorRate * 100).toFixed(2)}% is not under the target.`);
  }
  if (writeErrorRate === null) failures.push('No write operations were recorded.');
  else if (writeErrorRate >= targets.writeErrorRateMax) {
    failures.push(
      `Write error rate ${(writeErrorRate * 100).toFixed(2)}% is not under the target.`
    );
  }

  if (observation.sessionsEnded !== observation.sessionsPlanned) {
    failures.push(
      `${observation.sessionsPlanned - observation.sessionsEnded} of ${observation.sessionsPlanned} exhibitor flows never ended.`
    );
  }
  failures.push(...observation.reconciliationViolations);

  return { pass: failures.length === 0, failures, p95, readErrorRate, writeErrorRate };
}
