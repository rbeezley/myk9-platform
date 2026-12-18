/** MYK9-3224: per-class request counters for one device, read by load sessions and e2e. */
import { REQUEST_CLASSES, type RequestClass } from './requestClass';

export interface ClassStats {
  started: number;
  inFlight: number;
  peakInFlight: number;
  queuedNow: number;
  waitMsTotal: number;
  waitMsMax: number;
}

export interface RequestStatsSnapshot {
  classes: Record<RequestClass, ClassStats>;
  inFlightAll: number;
  peakInFlightAll: number;
  startedAll: number;
}

const emptyClass = (): ClassStats => ({
  started: 0,
  inFlight: 0,
  peakInFlight: 0,
  queuedNow: 0,
  waitMsTotal: 0,
  waitMsMax: 0,
});

export interface RequestStats {
  queued(cls: RequestClass): void;
  /** A request left the queue (or never queued, waitMs 0) and is now on the network. */
  started(cls: RequestClass, waitMs: number, wasQueued: boolean): void;
  finished(cls: RequestClass): void;
  /** A queued request ended without starting (aborted while waiting). */
  dequeued(cls: RequestClass): void;
  snapshot(): RequestStatsSnapshot;
  reset(): void;
}

export function createRequestStats(): RequestStats {
  let classes = {} as Record<RequestClass, ClassStats>;
  let inFlightAll = 0;
  let peakInFlightAll = 0;
  let startedAll = 0;
  const reset = (): void => {
    classes = Object.fromEntries(REQUEST_CLASSES.map(c => [c, emptyClass()])) as Record<
      RequestClass,
      ClassStats
    >;
    // A request in flight at reset finishes into a clamped gauge, never below zero.
    inFlightAll = 0;
    peakInFlightAll = 0;
    startedAll = 0;
  };
  reset();
  return {
    queued: cls => void classes[cls].queuedNow++,
    started(cls, waitMs, wasQueued) {
      const s = classes[cls];
      if (wasQueued) s.queuedNow = Math.max(0, s.queuedNow - 1);
      s.started++;
      s.inFlight++;
      s.peakInFlight = Math.max(s.peakInFlight, s.inFlight);
      s.waitMsTotal += waitMs;
      s.waitMsMax = Math.max(s.waitMsMax, waitMs);
      startedAll++;
      inFlightAll++;
      peakInFlightAll = Math.max(peakInFlightAll, inFlightAll);
    },
    finished(cls) {
      classes[cls].inFlight = Math.max(0, classes[cls].inFlight - 1);
      inFlightAll = Math.max(0, inFlightAll - 1);
    },
    dequeued: cls => void (classes[cls].queuedNow = Math.max(0, classes[cls].queuedNow - 1)),
    snapshot: () => ({
      classes: Object.fromEntries(
        REQUEST_CLASSES.map(c => [c, { ...classes[c] }])
      ) as RequestStatsSnapshot['classes'],
      inFlightAll,
      peakInFlightAll,
      startedAll,
    }),
    reset,
  };
}
