/**
 * MYK9-3224: a two-lane, priority-ordered limiter for reads (docs/plan-request-scheduler.md).
 *
 * The screen lane (screen, live) and the background lane (background, telemetry) have their own
 * caps, so background can never take a screen slot. Inside a lane the higher class goes first,
 * first-in-first-out within a class, and a waiter is promoted one class per `agingMs` it has
 * waited, so nothing is starved. A limit of Infinity is observe-only: everything starts at once.
 *
 * A task never holds a slot while waiting on another scheduled task; `run` does no nesting.
 */
import { READ_CLASSES, laneOf, type Lane, type ReadClass } from './requestClass';
import type { RequestStats } from './requestStats';

export interface SchedulerLimits {
  screen: number;
  background: number;
}

export interface RequestScheduler {
  run<R>(cls: ReadClass, task: () => Promise<R>, signal?: AbortSignal | null): Promise<R>;
  setLimits(limits: Partial<SchedulerLimits>): void;
  limits(): SchedulerLimits;
  /** No request of this lane starts for `ms`; running ones finish. Extends, never shortens. */
  pauseLane(lane: Lane, ms: number): void;
  /**
   * MYK9-3883: like a pause, but the caller can end it. No request of this lane starts until the
   * returned release is called or `maxMs` passes. A release never lifts a pause or another hold.
   */
  holdLane(lane: Lane, maxMs: number): () => void;
  /** Rejects every read still waiting for a slot (sign-out); running ones finish. */
  cancelQueued(reason: unknown): void;
}

/** A telemetry request that waited too long is dropped, not run late (its next tick replaces it). */
export class RequestDroppedError extends Error {
  override readonly name = 'RequestDroppedError';
  constructor() {
    super('Telemetry request dropped after waiting too long in the queue');
  }
}

export const TELEMETRY_DROP_MS = 15_000;

interface Waiter {
  cls: ReadClass;
  seq: number;
  queuedAt: number;
  start: () => void;
  cancel: (reason: unknown) => void;
}

export const DEFAULT_AGING_MS = 5_000;

export function createRequestScheduler(options: {
  limits: SchedulerLimits;
  stats: RequestStats;
  agingMs?: number;
  telemetryDropMs?: number;
  now?: () => number;
}): RequestScheduler {
  const {
    stats,
    agingMs = DEFAULT_AGING_MS,
    telemetryDropMs = TELEMETRY_DROP_MS,
    now = () => performance.now(),
  } = options;
  const limit: SchedulerLimits = { ...options.limits };
  const active: Record<Lane, number> = { screen: 0, background: 0 };
  const waiting: Record<Lane, Waiter[]> = { screen: [], background: [] };
  const pausedUntil: Record<Lane, number> = { screen: 0, background: 0 };
  const resumeTimer: Partial<Record<Lane, ReturnType<typeof setTimeout>>> = {};
  const holds: Record<Lane, Set<{ until: number }>> = { screen: new Set(), background: new Set() };
  let seq = 0;
  const blockedUntil = (lane: Lane) =>
    Math.max(pausedUntil[lane], ...[...holds[lane]].map(hold => hold.until));

  const rank = (cls: ReadClass) => READ_CLASSES.indexOf(cls);
  const laneTop = (lane: Lane) => rank(lane === 'screen' ? 'first' : 'background');
  const effectiveRank = (w: Waiter, at: number) =>
    Math.max(
      laneTop(laneOf(w.cls)),
      rank(w.cls) - Math.floor(Math.max(0, at - w.queuedAt) / agingMs)
    );

  function pump(lane: Lane): void {
    // While paused nothing starts; arm a timer for the remainder (a timer can fire a hair
    // early, and a request may queue after the last timer ran) so the queue is never stranded.
    const at = now();
    const until = blockedUntil(lane);
    if (waiting[lane].length > 0 && at < until) {
      clearTimeout(resumeTimer[lane]);
      resumeTimer[lane] = setTimeout(() => pump(lane), Math.ceil(until - at) + 1);
      return;
    }
    while (active[lane] < limit[lane] && waiting[lane].length > 0) {
      let best = 0;
      for (let i = 1; i < waiting[lane].length; i++) {
        const a = waiting[lane][i];
        const b = waiting[lane][best];
        const ra = effectiveRank(a, at);
        const rb = effectiveRank(b, at);
        if (ra < rb || (ra === rb && a.seq < b.seq)) best = i;
      }
      const [next] = waiting[lane].splice(best, 1);
      active[lane]++;
      next.start();
    }
  }

  return {
    run<R>(cls: ReadClass, task: () => Promise<R>, signal?: AbortSignal | null): Promise<R> {
      const lane = laneOf(cls);
      return new Promise<R>((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        const queuedAt = now();
        let wasQueued = false;
        let onAbort: (() => void) | undefined;
        const launch = (): void => {
          if (onAbort) signal?.removeEventListener('abort', onAbort);
          stats.started(cls, Math.max(0, now() - queuedAt), wasQueued);
          // The slot is released BEFORE the caller's promise settles, so a caller that runs
          // again straight after `await run()` never sees its own finished request as in flight.
          const release = (): void => {
            stats.finished(cls);
            active[lane]--;
            pump(lane);
          };
          new Promise<R>(started => started(task())).then(
            value => {
              release();
              resolve(value);
            },
            error => {
              release();
              reject(error);
            }
          );
        };
        if (
          active[lane] < limit[lane] &&
          waiting[lane].length === 0 &&
          now() >= blockedUntil(lane)
        ) {
          active[lane]++;
          launch();
          return;
        }
        wasQueued = true;
        const waiter: Waiter = {
          cls,
          seq: seq++,
          queuedAt,
          start: launch,
          cancel: () => undefined,
        };
        waiting[lane].push(waiter);
        stats.queued(cls);
        let dropTimer: ReturnType<typeof setTimeout> | undefined;
        if (cls === 'telemetry') {
          dropTimer = setTimeout(() => {
            const i = waiting[lane].indexOf(waiter);
            if (i < 0) return;
            waiting[lane].splice(i, 1);
            stats.dequeued(cls);
            if (onAbort) signal?.removeEventListener('abort', onAbort);
            reject(new RequestDroppedError());
          }, telemetryDropMs);
          waiter.start = () => {
            clearTimeout(dropTimer);
            launch();
          };
        }
        if (signal) {
          onAbort = () => {
            const i = waiting[lane].indexOf(waiter);
            if (i < 0) return;
            waiting[lane].splice(i, 1);
            stats.dequeued(cls);
            clearTimeout(dropTimer);
            reject(signal.reason);
          };
          signal.addEventListener('abort', onAbort, { once: true });
        }
        waiter.cancel = reason => {
          const i = waiting[lane].indexOf(waiter);
          if (i < 0) return;
          waiting[lane].splice(i, 1);
          stats.dequeued(cls);
          clearTimeout(dropTimer);
          if (onAbort) signal?.removeEventListener('abort', onAbort);
          reject(reason);
        };
        pump(lane); // starts it if the lane has room, or arms the resume timer if it is paused
      });
    },
    setLimits(next) {
      // A missing, non-numeric or sub-1 cap would stall a lane for good, so it is ignored.
      for (const lane of ['screen', 'background'] as const) {
        const value = next[lane];
        if (typeof value === 'number' && value >= 1) limit[lane] = value;
      }
      pump('screen');
      pump('background');
    },
    cancelQueued(reason) {
      for (const lane of ['screen', 'background'] as const) {
        for (const waiter of [...waiting[lane]]) waiter.cancel(reason);
      }
    },
    limits: () => ({ ...limit }),
    pauseLane(lane, ms) {
      const until = now() + Math.max(0, ms);
      if (until <= pausedUntil[lane]) return;
      pausedUntil[lane] = until;
      clearTimeout(resumeTimer[lane]);
      resumeTimer[lane] = setTimeout(() => pump(lane), Math.max(0, until - now()) + 1);
    },
    holdLane(lane, maxMs) {
      const hold = { until: now() + Math.max(0, maxMs) };
      holds[lane].add(hold);
      return () => {
        if (holds[lane].delete(hold)) pump(lane);
      };
    },
  };
}
