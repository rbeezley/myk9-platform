/**
 * Keeps a periodic background request (heartbeat) from piling onto a struggling database
 * (MYK9-3222). It does two things a bare `setInterval` does not:
 *
 * 1. At most one request in flight. A tick that fires while the previous request is still
 *    pending is skipped. A request that has been pending longer than `staleAfterMs` is treated
 *    as hung, so a stuck request can never block future ticks (revocation detection must keep
 *    running).
 * 2. Backoff after failure. Each consecutive failure doubles the wait before the next tick, up
 *    to `maxMs`. Jitter only shortens the wait (80-100%), so `maxMs` is a true ceiling while a
 *    room of devices still does not retry in the same second. The wait is measured from when the
 *    failed request started, and a tick within `TICK_SLACK_MS` of it counts as due, so a periodic
 *    timer whose period divides `maxMs` never slips a whole extra tick past the ceiling. A
 *    success resets it.
 */
export interface HeartbeatGateOptions {
  /** A request pending this long counts as hung and no longer blocks the next one. */
  staleAfterMs: number;
  /** Wait after the first failure; doubles per consecutive failure. */
  baseMs: number;
  /** Longest wait the backoff may reach. */
  maxMs: number;
  random?: () => number;
}

export interface HeartbeatGate {
  /** Returns a token when a request may start now, or null to skip this tick. */
  begin(options?: { ignoreBackoff?: boolean }, now?: number): number | null;
  /** Reports the outcome. A superseded (hung then replaced) request is ignored. */
  end(token: number, ok: boolean): void;
}

const TICK_SLACK_MS = 1_000;

export function createHeartbeatGate({
  staleAfterMs,
  baseMs,
  maxMs,
  random = Math.random,
}: HeartbeatGateOptions): HeartbeatGate {
  let seq = 0;
  let startedAt: number | null = null;
  let failures = 0;
  let blockedUntil = 0;
  let lastStartedAt = 0;

  return {
    begin({ ignoreBackoff = false } = {}, now = Date.now()) {
      if (startedAt !== null && now - startedAt < staleAfterMs) return null;
      if (!ignoreBackoff && now + TICK_SLACK_MS < blockedUntil) return null;
      startedAt = now;
      lastStartedAt = now;
      seq += 1;
      return seq;
    },
    end(token, ok) {
      if (token !== seq) return;
      startedAt = null;
      if (ok) {
        failures = 0;
        blockedUntil = 0;
        return;
      }
      failures += 1;
      const wait = Math.min(maxMs, baseMs * 2 ** failures);
      blockedUntil = lastStartedAt + wait * (0.8 + random() * 0.2);
    },
  };
}
