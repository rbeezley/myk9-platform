import type { LoadSessionAssignment } from './loadAssignments';
import { WRITER_WORKLOAD_KINDS, type LoadWorkloadKind } from './loadScenario';

/**
 * Which sessions a real browser drives and which an API-level virtual user drives.
 *
 * Every writer stays on a browser: OCC, the replication queue, the offline store
 * and the mutation upload path are exactly what a write workload has to exercise,
 * and a virtual user bypasses all three. Readers move to virtual users because
 * 270 Chromium contexts do not fit on sixteen free runners — all-browser
 * generation needs 22.4 contexts per runner against today's 6-7.
 *
 * A sample of readers stays on real browsers regardless. A virtual reader issues
 * the same requests but never paints, so it cannot catch a client-side rendering
 * regression; without the sample, a passing run would claim coverage it does not
 * have.
 */

/** Reader kinds. Everything else either writes or is a distinct low-count surface. */
const READER_WORKLOAD_KINDS: readonly LoadWorkloadKind[] = ['exhibitor-read', 'run-order-read'];

export interface LoadGenerationPlan {
  /** Sessions driven by a real browser context. */
  readonly browser: readonly LoadSessionAssignment[];
  /** Sessions driven by an API-level virtual user. */
  readonly virtualUser: readonly LoadSessionAssignment[];
}

/**
 * Browser contexts one free runner may drive in a G9 shard (MYK9-126 headroom).
 *
 * The 358 / 20 workload on sixteen runners places 6-8 contexts on each, and run
 * 39390552156 measured every runner HEALTHY at that density: host CPU p95
 * 43-47%, browser-control coverage about 100%. At 12-13 contexts (the old
 * eight-runner topology) runners sat at 83-89% CPU p95, and at 25 (four
 * runners) all saturated at 100% with 73% browser-control coverage. A shard
 * above this budget refuses to open a single context, so a topology change
 * cannot silently pack runners back into saturation and spend an approved window.
 */
export const MAX_BROWSER_CONTEXTS_PER_RUNNER = 8;

export interface LoadGenerationPlanOptions {
  /**
   * Readers kept on a real browser. One per runner preserves rendering evidence
   * on every shard rather than concentrating it on one.
   */
  readonly browserReaderSample: number;
  /**
   * Treat `browserReaderSample` as a count PER READER KIND rather than in total, so each route a
   * reader drives (My run schedule, the run order) keeps browser coverage on every shard
   * (MYK9-3208). A sampled reader that would push a runner past `maxBrowserSessions` stays virtual
   * instead: the context budget is a hard ceiling, coverage is not. Default false.
   */
  readonly browserReaderSamplePerKind?: boolean;
  /** When set, a plan needing more browser sessions than this throws. */
  readonly maxBrowserSessions?: number;
}

/**
 * The generation options a runner uses. A distributed shard is held to the
 * measured context budget; a local or smoke run (no shard) is not.
 */
export function generationOptionsFor(shard: unknown): LoadGenerationPlanOptions {
  return shard
    ? {
        browserReaderSample: 1,
        browserReaderSamplePerKind: true,
        maxBrowserSessions: MAX_BROWSER_CONTEXTS_PER_RUNNER,
      }
    : { browserReaderSample: 1, browserReaderSamplePerKind: true };
}

export function isReaderWorkload(kind: LoadWorkloadKind): boolean {
  return READER_WORKLOAD_KINDS.includes(kind);
}

export function planGeneration(
  assignments: readonly LoadSessionAssignment[],
  options: LoadGenerationPlanOptions
): LoadGenerationPlan {
  if (!Number.isInteger(options.browserReaderSample) || options.browserReaderSample < 0) {
    throw new Error(
      `browserReaderSample must be a non-negative integer; received ${options.browserReaderSample}.`
    );
  }

  const browser: LoadSessionAssignment[] = [];
  const virtualUser: LoadSessionAssignment[] = [];
  const max = options.maxBrowserSessions;
  const readers: LoadSessionAssignment[] = [];

  for (const assignment of assignments) {
    if (isReaderWorkload(assignment.kind) && !WRITER_WORKLOAD_KINDS.includes(assignment.kind)) {
      readers.push(assignment);
    } else {
      // Writers stay real, and operations sessions are a distinct surface at low count.
      browser.push(assignment);
    }
  }

  // Readers sampled per kind are admitted only while the runner stays inside its budget; the
  // total-sample mode keeps its old behaviour and lets the budget check below throw.
  const perKind = options.browserReaderSamplePerKind === true;
  const sampledByKind = new Map<LoadWorkloadKind, number>();
  let sampledReaders = 0;
  for (const assignment of readers) {
    const taken = perKind ? (sampledByKind.get(assignment.kind) ?? 0) : sampledReaders;
    const roomLeft = !perKind || max === undefined || browser.length < max;
    if (taken < options.browserReaderSample && roomLeft) {
      sampledByKind.set(assignment.kind, (sampledByKind.get(assignment.kind) ?? 0) + 1);
      sampledReaders += 1;
      browser.push(assignment);
    } else {
      virtualUser.push(assignment);
    }
  }
  browser.sort((a, b) => a.sequence - b.sequence);

  if (max !== undefined && browser.length > max) {
    throw new Error(
      `Generator headroom: this runner would drive ${browser.length} browser contexts, over the ${max}-context budget that keeps free runners unsaturated. Add runners; do not weaken the workload (MYK9-126).`
    );
  }
  return { browser, virtualUser };
}

/** Counts for the evidence split, so a reader knows which sessions proved what. */
export function describeGenerationPlan(plan: LoadGenerationPlan): {
  browserSessions: number;
  virtualUserSessions: number;
} {
  return {
    browserSessions: plan.browser.length,
    virtualUserSessions: plan.virtualUser.length,
  };
}
