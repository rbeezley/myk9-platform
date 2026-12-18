// The sampler takes its baseline before load starts so the first statement
// snapshot excludes rehearsal traffic, and keeps sampling past the scenario so
// the closing snapshot covers work still draining.
//
// Acquiring it takes two Metrics API attempts of up to METRICS_ATTEMPT_TIMEOUT_MS
// each (a timeout is retried once), so the lead must cover both plus the
// concurrent statement and scheduled-write reads. A 15s lead let one timeout push
// the retry past the barrier and cost the whole artifact (MYK9-2900). The longer
// lead is safe because the sampler counts coverage and peaks only from the
// barrier, never from this idle lead.
//
// 28 s, not 15 s (MYK9-3200): run 50230256704 logged Metrics API answers of 6 to 14 s
// while the database was saturated, and 12 of 25 attempts past 15 s, so CPU coverage fell
// under 80% in three runs running. Two attempts (56 s) still fit inside the 60 s sample
// interval, so a retried sample never overlaps the next one.
export const METRICS_ATTEMPT_TIMEOUT_MS = 28_000;
export const PLATFORM_BASELINE_LEAD_MS = 2 * METRICS_ATTEMPT_TIMEOUT_MS + 30_000;
// Each session's teardown can still be hitting the database for
// QUEUE_DRAIN_TIMEOUT_MS (90s) plus three queue probes at QUEUE_PROBE_DEADLINE_MS
// (20s each): one before the drain, one the drain itself may start just under its
// deadline, and one after. Stopping earlier drops those flushes from the closing
// snapshot and under-reports peakConnections -- and the gate only fails when
// connections EXCEED the cap, so a truncated window can turn a real breach into a
// pass. Kept a literal so the sampler needs no @myk9/replication at runtime, and
// pinned against the composed bound in the tests so the two cannot drift.
export const PLATFORM_DRAIN_GRACE_MS = 150_000;

export interface PlatformSamplingWindow {
  /** Wait this long before taking the baseline snapshot. */
  baselineDelayMs: number;
  /** Stop sampling at this absolute epoch millisecond. */
  stopAtMs: number;
}

export function platformSamplingWindow(input: {
  startAtMs: number;
  durationMs: number;
  nowMs: number;
}): PlatformSamplingWindow {
  const { startAtMs, durationMs, nowMs } = input;
  if (!Number.isSafeInteger(startAtMs) || startAtMs <= 0) {
    throw new Error('Platform sampling requires a valid synchronized start.');
  }
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) {
    throw new Error('Platform sampling requires a positive scenario duration.');
  }

  const baselineAtMs = startAtMs - PLATFORM_BASELINE_LEAD_MS;
  const stopAtMs = startAtMs + durationMs + PLATFORM_DRAIN_GRACE_MS;
  // Fail closed rather than emit a window that never covered the load, which
  // would read downstream as complete telemetry.
  if (nowMs >= stopAtMs) {
    throw new Error('Platform sampling missed the synchronized load window entirely.');
  }
  if (nowMs > baselineAtMs + PLATFORM_BASELINE_LEAD_MS) {
    throw new Error('Platform sampling cannot take a baseline after load has started.');
  }

  return { baselineDelayMs: Math.max(0, baselineAtMs - nowMs), stopAtMs };
}

/**
 * A baseline snapshot taken after load starts already contains rehearsal traffic,
 * so every statement delta computed against it undercounts the run — while the
 * artifact still pairs with the rehearsal and reads as complete telemetry.
 */
export function assertBaselineBeforeStart(input: {
  startAtMs: number;
  baselineCompletedAtMs: number;
}): void {
  if (input.baselineCompletedAtMs >= input.startAtMs) {
    throw new Error(
      'Platform baseline completed after load started; telemetry would undercount the rehearsal.'
    );
  }
}
