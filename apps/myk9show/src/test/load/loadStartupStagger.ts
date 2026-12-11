/**
 * Shard startup pacing for the G9 rehearsal (MYK9-126).
 *
 * Run 48369516674: all 16 shards started their setup at the same instant, and
 * each fired four staff password grants at once, two UI sign-ins on the SAME two
 * shared accounts, an exhibitor grant and a `manageable_show_ids()` read. That is
 * ~110 auth grants and ~64 pooled reads inside a few seconds, roughly 20 minutes
 * BEFORE the synchronized start. Five shards died there (Auth 504, Auth 500, no
 * session in 45 s, two PostgREST `PGRST003` pool timeouts) and the aggregation
 * refused the whole run, burning an approved window on a phase that is not
 * measured. Real show days do not sign sixteen devices into one account in the
 * same second.
 *
 * Two controls, both confined to the unmeasured pre-barrier phase:
 *
 * 1. Stagger: shard `n` starts its setup `n * STARTUP_STAGGER_STEP_MS` late.
 * 2. Bounded retry: a transient setup failure is retried after a jittered
 *    backoff while enough time remains before the barrier. Nothing after the
 *    barrier is retried, and every retry is logged so contention stays visible.
 *
 * Neither changes the workload, thresholds, session counts or the measured window.
 */

export const STARTUP_STAGGER_STEP_MS = 40_000;
/** Setup attempts per shard, the first included. */
export const MAX_SETUP_ATTEMPTS = 3;
const RETRY_BACKOFF_BASE_MS = 20_000;
const RETRY_BACKOFF_JITTER_MS = 20_000;
/**
 * Slack the barrier must still hold after a retry backoff, so a retried setup can
 * finish (context preparation took up to ~55 s on healthy runners) instead of
 * trading a startup failure for a missed barrier.
 */
export const MIN_BARRIER_SLACK_AFTER_RETRY_MS = 4 * 60_000;

/**
 * Slots are anchored to the barrier, not to when a runner happens to become ready.
 * A per-runner sleep of `index * step` charged a late runner (slow allocation or
 * production build) the whole stagger again on top of the time it had already
 * lost, and could push an otherwise-ready shard past the barrier (review of
 * PR 5067). Shard `n` signs in at `startAt - 20 min + n * step`; a runner already
 * past its slot goes immediately. Setup is ready ~22 min before the barrier on the
 * 25-minute window, so slots start after readiness and leave >= 10 min of slack.
 *
 * Run 48469990732 (15 s step, 15 min origin): sign-in held, but each shard's
 * two-role warm-up pulls the full show replica, and 16 of them inside four minutes
 * overlapped. Statement timeouts began at 04:30Z, the first slot, ~14 min before the
 * barrier, and 7 shards failed to leave /sign-in. A 40 s step spreads the 32 pulls
 * over ~10 min so only about two overlap. The measured window is unchanged.
 */
export const STARTUP_SLOT_ORIGIN_BEFORE_BARRIER_MS = 20 * 60_000;

export function startupSlotDelayMs(shardIndex: number, startAtMs: number, nowMs: number): number {
  if (!Number.isInteger(shardIndex) || shardIndex < 0) {
    throw new Error('Shard index must be a non-negative integer.');
  }
  const slotAtMs =
    startAtMs - STARTUP_SLOT_ORIGIN_BEFORE_BARRIER_MS + shardIndex * STARTUP_STAGGER_STEP_MS;
  return Math.max(0, slotAtMs - nowMs);
}

const TRANSIENT_SETUP_FAILURE_PATTERNS: readonly RegExp[] = [
  // PostgREST pool exhaustion (PGRST003) and Supavisor checkout timeouts.
  /timed out acquiring connection/i,
  /unable to check out connection/i,
  /PGRST00[03]/,
  // GoTrue/PostgREST gateway or server errors, as the sign-in diagnostics word them.
  /returned 50[0234]\b/,
  // The same failures worded by supabase-js, with the status the harness now keeps.
  /\(HTTP 50[0234]\)|\bHTTP 50[0234]\b|bad gateway|gateway time-?out/i,
  /\[auth-never-returned\]/,
  // supabase-js surfaces a gateway failure as a bare status or a fetch failure.
  /\b50[0234]\b.*(gateway|service unavailable|timeout)/i,
  /fetch failed|network request failed|ECONNRESET|ETIMEDOUT/i,
];

/**
 * Only service-side transients. A 4xx (bad credential, 429 rate limit, ban) is the
 * service's answer about one account, and retrying a 429 makes it worse.
 */
export function isTransientSetupFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (
    /returned 4\d\d\b/.test(message) ||
    /\(HTTP 4\d\d\)/.test(message) ||
    /\[rejected\]/.test(message)
  )
    return false;
  return TRANSIENT_SETUP_FAILURE_PATTERNS.some(pattern => pattern.test(message));
}

export interface SetupRetryOptions {
  startAtMs: number;
  now?: () => number;
  delay?: (milliseconds: number) => Promise<void>;
  /** Uniform [0, 1); injectable so tests are deterministic. */
  random?: () => number;
  log?: (message: string) => void;
}

/**
 * Runs `setup` and retries transient failures while the barrier leaves room.
 * Rethrows the LAST error when it is not transient, attempts are spent, or the
 * remaining time before `startAtMs` would drop under the safety slack.
 */
export async function runSetupWithBoundedRetry<T>(
  label: string,
  setup: () => Promise<T>,
  options: SetupRetryOptions
): Promise<T> {
  const now = options.now ?? Date.now;
  const delay = options.delay ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const random = options.random ?? Math.random;
  const log = options.log ?? ((message: string) => console.warn(message));

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await setup();
    } catch (error) {
      const backoffMs = RETRY_BACKOFF_BASE_MS + Math.floor(random() * RETRY_BACKOFF_JITTER_MS);
      const slackAfterBackoffMs = options.startAtMs - (now() + backoffMs);
      const reason = error instanceof Error ? error.message : String(error);
      const retryable =
        attempt < MAX_SETUP_ATTEMPTS &&
        isTransientSetupFailure(error) &&
        slackAfterBackoffMs >= MIN_BARRIER_SLACK_AFTER_RETRY_MS;
      if (!retryable) {
        log(
          `[load-startup] ${label}: attempt ${attempt} failed and will not be retried: ${reason.slice(0, 300)}`
        );
        throw error;
      }
      log(
        `[load-startup] ${label}: attempt ${attempt} failed (${reason.slice(0, 300)}); retrying in ${backoffMs} ms, ${Math.round(slackAfterBackoffMs / 1_000)} s of slack left after the backoff.`
      );
      await delay(backoffMs);
    }
  }
}
