export const SCORING_WORKER_QUERY_FRAGMENT = 'ringside_update_entry';
export const DEFAULT_QUIET_ROLLBACK_SAMPLES = 3;

/**
 * How long the target must stay quiet before cleanup may reseed.
 *
 * Run 30554514528 reseeded while timed-out scoring was still writing and drove
 * about 2,355 rollbacks a second until Supabase was restarted (MYK9-126). Three
 * equal samples read back to back could pass inside one lull, so the quiet
 * window has to span wall-clock time as well as a sample count.
 */
export const DEFAULT_QUIET_WINDOW_MS = 30_000;
export const DEFAULT_DRAIN_TIMEOUT_MS = 180_000;
export const DEFAULT_DRAIN_POLL_MS = 5_000;

export interface RollbackSample {
  scoringWorkers: number;
  rollbackCount: number;
  /** When the sample was read, in ms. Required for a time-bounded window. */
  sampledAtMs?: number;
}

export function isScoringWorkerQuery(query: string): boolean {
  return query.toLowerCase().includes(SCORING_WORKER_QUERY_FRAGMENT);
}

/**
 * True when the trailing samples show zero scoring workers and an unchanged
 * rollback counter, over at least `requiredSamples` samples and, when
 * `minimumWindowMs` is above zero, at least that much wall-clock time.
 */
export function hasQuietRollbackWindow(
  samples: readonly RollbackSample[],
  requiredSamples = DEFAULT_QUIET_ROLLBACK_SAMPLES,
  minimumWindowMs = 0
): boolean {
  if (!Number.isInteger(requiredSamples) || requiredSamples <= 0) return false;
  const latest = samples[samples.length - 1];
  if (!latest || !Number.isSafeInteger(latest.rollbackCount)) return false;
  let quietStart = samples.length;
  while (
    quietStart > 0 &&
    samples[quietStart - 1].scoringWorkers === 0 &&
    samples[quietStart - 1].rollbackCount === latest.rollbackCount
  ) {
    quietStart -= 1;
  }
  if (samples.length - quietStart < requiredSamples) return false;
  if (minimumWindowMs <= 0) return true;
  const first = samples[quietStart].sampledAtMs;
  const last = latest.sampledAtMs;
  if (first === undefined || last === undefined) return false;
  if (!Number.isFinite(first) || !Number.isFinite(last)) return false;
  return last - first >= minimumWindowMs;
}

export interface ScoringDrainPort {
  /** Cancels this rehearsal's in-flight scoring statements. */
  cancelScoringWorkers(): Promise<void>;
  /** Active scoring workers across the target, and the database rollback counter. */
  readRollbackSample(): Promise<Pick<RollbackSample, 'scoringWorkers' | 'rollbackCount'>>;
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface ScoringDrainOptions {
  timeoutMs?: number;
  pollMs?: number;
  quietWindowMs?: number;
  requiredSamples?: number;
}

/**
 * Abort and drain in-flight scoring before the cleanup reseed.
 *
 * Fails closed: it resolves only after a quiet window, and rejects on timeout or
 * on any unreadable sample, so the reseed step (gated on this step succeeding)
 * never runs over live scoring writes.
 */
export async function drainScoringWork(
  port: ScoringDrainPort,
  options: ScoringDrainOptions = {}
): Promise<RollbackSample[]> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_DRAIN_TIMEOUT_MS;
  const pollMs = options.pollMs ?? DEFAULT_DRAIN_POLL_MS;
  const quietWindowMs = options.quietWindowMs ?? DEFAULT_QUIET_WINDOW_MS;
  const requiredSamples = options.requiredSamples ?? DEFAULT_QUIET_ROLLBACK_SAMPLES;
  const samples: RollbackSample[] = [];
  const deadline = port.now() + timeoutMs;

  await port.cancelScoringWorkers();
  while (port.now() <= deadline) {
    const { scoringWorkers, rollbackCount } = await port.readRollbackSample();
    if (!Number.isSafeInteger(scoringWorkers) || !Number.isSafeInteger(rollbackCount)) {
      throw new Error('Cleanup refused to reseed: a rollback sample was unreadable.');
    }
    samples.push({ scoringWorkers, rollbackCount, sampledAtMs: port.now() });
    if (hasQuietRollbackWindow(samples, requiredSamples, quietWindowMs)) return samples;
    if (scoringWorkers > 0) await port.cancelScoringWorkers();
    await port.sleep(pollMs);
  }

  const last = samples[samples.length - 1];
  const lastText = last
    ? `${last.scoringWorkers} scoring workers, rollback counter ${last.rollbackCount}`
    : 'none';
  throw new Error(
    `Cleanup refused to reseed: scoring workers or rollbacks did not stay quiet for ${quietWindowMs} ms within ${timeoutMs} ms (last sample: ${lastText}).`
  );
}
