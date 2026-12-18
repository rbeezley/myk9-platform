/**
 * A self-scheduling heartbeat that stays out of a struggling database's way (MYK9-3222).
 *
 * Unlike a bare `setInterval`, the next run is scheduled only when the previous one ends:
 * 1. One request in flight. A hung request (pending past `staleAfterMs`) is abandoned and counted
 *    as a failure, so it can never block future runs, and its late answer is ignored.
 * 2. Backoff after failure. Each consecutive failure doubles the wait, up to `maxMs`. Jitter only
 *    shortens the wait (80-100%), so `maxMs` is a true ceiling, and because the next run is its own
 *    timer, jittered waits really spread out devices that failed together. Waits are measured from
 *    the START of the failed run, so the period never exceeds the ceiling.
 * 3. `kick()` asks for a run now (a route change, a tab coming back). It never starts a second
 *    request, and honours backoff unless `ignoreBackoff` is set.
 *
 * `run` resolves true (healthy answer), false (failure) or null (nothing attempted, such as a
 * hidden tab: no effect on backoff).
 */
export interface HeartbeatLoopOptions {
  run: () => Promise<boolean | null>;
  /** Wait between healthy runs. */
  baseMs: number;
  /** Longest wait while runs keep failing. */
  maxMs: number;
  /** A run pending this long is abandoned as failed. */
  staleAfterMs: number;
  /** Delay before the first run. */
  initialDelayMs?: number;
  random?: () => number;
}

export interface HeartbeatLoop {
  kick(options?: { ignoreBackoff?: boolean }): void;
  stop(): void;
}

export function startHeartbeatLoop({
  run,
  baseMs,
  maxMs,
  staleAfterMs,
  initialDelayMs = 0,
  random = Math.random,
}: HeartbeatLoopOptions): HeartbeatLoop {
  let stopped = false;
  let seq = 0;
  let inFlight = false;
  let startedAt = 0;
  let failures = 0;
  let dueAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;

  function schedule(delayMs: number) {
    clearTimeout(timer);
    dueAt = Date.now() + delayMs;
    timer = setTimeout(start, delayMs);
  }

  /** Next wait, measured from the start of the run that just ended. */
  function nextDelay(): number {
    const target =
      failures > 0 ? Math.min(maxMs, baseMs * 2 ** failures) * (0.8 + random() * 0.2) : baseMs;
    return Math.max(0, target - (Date.now() - startedAt));
  }

  function finish(token: number, outcome: boolean | null) {
    if (stopped || token !== seq) return;
    clearTimeout(watchdog);
    inFlight = false;
    if (outcome === true) failures = 0;
    else if (outcome === false) failures += 1;
    schedule(nextDelay());
  }

  function start() {
    if (stopped) return;
    if (inFlight && Date.now() - startedAt < staleAfterMs) return;
    clearTimeout(timer);
    clearTimeout(watchdog);
    seq += 1;
    const token = seq;
    inFlight = true;
    startedAt = Date.now();
    watchdog = setTimeout(() => finish(token, false), staleAfterMs);
    run().then(
      outcome => finish(token, outcome),
      () => finish(token, false)
    );
  }

  schedule(initialDelayMs);

  return {
    kick({ ignoreBackoff = false } = {}) {
      if (stopped) return;
      if (inFlight && Date.now() - startedAt < staleAfterMs) return;
      if (!ignoreBackoff && failures > 0 && dueAt > Date.now()) return;
      start();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(watchdog);
    },
  };
}
