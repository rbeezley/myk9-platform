import { METRICS_ATTEMPT_TIMEOUT_MS } from './loadPlatformWindow';

/**
 * Timing rules and miss bookkeeping for the platform sampler's two streams
 * (MYK9-3258). Kept apart from loadPlatformSampler so that file does not grow.
 */

export const RESOURCE_INTERVAL_MS = 60_000;
/** Long enough for the Metrics API to publish new counters after a stale answer. */
export const STALE_REREAD_DELAY_MS = 15_000;
/** A re-read must finish before the next slot starts, with this much room. */
const SLOT_MARGIN_MS = 2_000;
/** Whether a stale re-read, waited for and allowed its full deadline, fits in this slot. */
export function resourceRereadFits(slotStartedAt: number, nowMs: number): boolean {
  return (
    nowMs + STALE_REREAD_DELAY_MS + METRICS_ATTEMPT_TIMEOUT_MS <=
    slotStartedAt + RESOURCE_INTERVAL_MS - SLOT_MARGIN_MS
  );
}

export interface ConnectionSamplingFailure {
  /**
   * `busy`: the previous probe had not answered when the next was due.
   * `timeout`: a probe passed its deadline. `error`: psql failed or answered
   * something unreadable.
   */
  kind: 'busy' | 'timeout' | 'error';
  count: number;
}

export interface ConnectionMissSummary {
  failures: ConnectionSamplingFailure[];
  /** Longest stretch with no answered probe, from the barrier to stop. */
  longestGapMs?: number;
}

/**
 * The stretch ends at the last probe outcome the tracker saw, never at a time
 * the caller passes: stop() goes on to slow reads (statement snapshot, the
 * stop-time Metrics API read) that are not probe time, and twice a passed-in
 * end time counted them as a probe outage.
 */
export function connectionMissTracker() {
  const counts = new Map<ConnectionSamplingFailure['kind'], number>();
  let startedAt: number | undefined;
  let lastSuccessAt: number | undefined;
  let lastOutcomeAt: number | undefined;
  let longestGapMs = 0;
  return {
    start(atMs: number) {
      startedAt = atMs;
    },
    success(atMs: number) {
      const since = lastSuccessAt ?? startedAt;
      if (since !== undefined) longestGapMs = Math.max(longestGapMs, atMs - since);
      lastSuccessAt = atMs;
      lastOutcomeAt = atMs;
    },
    miss(kind: ConnectionSamplingFailure['kind'], atMs: number) {
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      lastOutcomeAt = Math.max(lastOutcomeAt ?? atMs, atMs);
    },
    summary(): ConnectionMissSummary {
      const since = lastSuccessAt ?? startedAt;
      const end = lastOutcomeAt ?? since;
      const gap =
        since === undefined || end === undefined ? undefined : Math.max(longestGapMs, end - since);
      return {
        failures: (['busy', 'timeout', 'error'] as const)
          .filter(kind => (counts.get(kind) ?? 0) > 0)
          .map(kind => ({ kind, count: counts.get(kind) ?? 0 })),
        ...(gap !== undefined ? { longestGapMs: gap } : {}),
      };
    },
  };
}
