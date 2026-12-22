/**
 * Timing rules and miss bookkeeping for the platform sampler's two streams
 * (MYK9-3258). Kept apart from loadPlatformSampler so that file does not grow.
 */

/** How often the Metrics API is asked. It publishes new counters once a minute. */
export const RESOURCE_POLL_MS = 15_000;
/** Coverage is counted in slots of one refresh period. */
const COVERAGE_SLOT_MS = 60_000;
/**
 * The longest interval that still counts as measured: one scrape missed. Over
 * anything longer a peak averages away, so that time is not covered.
 */
export const MAX_RESOLVED_INTERVAL_SECONDS = 150;

export interface ObservedInterval {
  /** When the sampler saw the previous scrape and this one. */
  readonly fromMs: number;
  readonly toMs: number;
  /** Time between the two scrapes. */
  readonly seconds: number;
}

interface CpuTotals {
  readonly cpuSecondsByMode: ReadonlyMap<string, number>;
  readonly cpuCount?: number;
}

/**
 * Time between two scrapes, from the instance's own CPU clock: every processor
 * accounts for every second in some mode. Read times only place it to within a
 * poll, which would skew the I/O and swap rates. Falls back to the read times when
 * the two disagree by more than a refresh and a poll (a restart, a lost series).
 */
export function scrapeSeconds(previous: CpuTotals, current: CpuTotals, readSeconds: number) {
  let total = 0;
  for (const [mode, value] of current.cpuSecondsByMode) {
    total += value - (previous.cpuSecondsByMode.get(mode) ?? value);
  }
  const seconds = total / (current.cpuCount || 1);
  const tolerance = (COVERAGE_SLOT_MS + RESOURCE_POLL_MS) / 1_000;
  return seconds > 0 && Math.abs(seconds - readSeconds) <= tolerance ? seconds : readSeconds;
}

/**
 * How much of the load window has a resolved measurement, as `succeeded` of
 * `attempts` one-minute slots, rounded down. `longestGapMs` is the longest the
 * sampler went without new counters.
 */
export function measuredSlots(
  intervals: readonly ObservedInterval[],
  windowStartMs: number | undefined,
  windowEndMs: number
): { attempts: number; succeeded: number; longestGapMs?: number } {
  // Stopped before the barrier: there is no load window to measure.
  if (windowStartMs === undefined) return { attempts: 0, succeeded: 0 };
  const windowMs = windowEndMs - windowStartMs;
  const attempts = Math.max(1, Math.round(windowMs / COVERAGE_SLOT_MS));
  let coveredMs = 0;
  let longestGapMs = 0;
  let lastSeenAt = windowStartMs;
  let resolved = 0;
  for (const interval of intervals) {
    longestGapMs = Math.max(longestGapMs, interval.toMs - interval.fromMs);
    lastSeenAt = interval.toMs;
    if (interval.seconds > MAX_RESOLVED_INTERVAL_SECONDS) continue;
    resolved += 1;
    coveredMs += Math.max(
      0,
      Math.min(interval.toMs, windowEndMs) - Math.max(interval.fromMs, windowStartMs)
    );
  }
  longestGapMs = Math.max(longestGapMs, windowEndMs - lastSeenAt);
  const share = windowMs > 0 ? Math.min(1, coveredMs / windowMs) : resolved > 0 ? 1 : 0;
  return { attempts, succeeded: Math.floor(attempts * share + 1e-9), longestGapMs };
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
