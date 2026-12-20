/**
 * MYK9-3224: additive-increase / multiplicative-decrease control of the per-device caps
 * (docs/plan-request-scheduler.md, "Overload and retry storms").
 *
 * Overload (5xx, 429, a read-deadline timeout, a network failure) halves the lane's cap down to
 * its floor and (background only) pauses the lane for the server's Retry-After or 2 s, scaled by a random 0.5 to
 * 1.5 so devices never retry in step. After `GROW_AFTER` healthy answers the cap grows by one,
 * back to its ceiling. The screen lane's floor is 2, so the open screen always progresses.
 *
 * MYK9-3268: after `DEEP_AFTER` overloads in a row with no healthy answer between them, the floor
 * drops to `deepFloor` (1 request per phone for the screen lane), so a fleet of phones stops
 * keeping 2 requests each against a saturated database. The first healthy answer restores the
 * normal floor; the cap then grows back one step per `GROW_AFTER` healthy answers as before.
 */
import type { Lane } from './requestClass';
import type { RequestScheduler, SchedulerLimits } from './requestScheduler';

export const GROW_AFTER = 10;
export const DEEP_AFTER = 3;
export const BASE_PAUSE_MS = 2_000;
export const MAX_PAUSE_MS = 30_000;

export interface PressureController {
  ok(lane: Lane): void;
  overload(lane: Lane, retryAfterMs?: number | null): void;
}

export function createPressureController(options: {
  scheduler: RequestScheduler;
  ceiling: SchedulerLimits;
  floor: SchedulerLimits;
  /** Floor used after DEEP_AFTER consecutive overloads; defaults to `floor`. */
  deepFloor?: SchedulerLimits;
  random?: () => number;
}): PressureController {
  const { scheduler, ceiling, floor, deepFloor = floor, random = Math.random } = options;
  const healthy: Record<Lane, number> = { screen: 0, background: 0 };
  const streak: Record<Lane, number> = { screen: 0, background: 0 };
  return {
    ok(lane) {
      streak[lane] = 0;
      // Restore the normal floor on the first healthy answer after a deep drop.
      if (scheduler.limits()[lane] < floor[lane]) scheduler.setLimits({ [lane]: floor[lane] });
      if (++healthy[lane] < GROW_AFTER) return;
      healthy[lane] = 0;
      const current = scheduler.limits()[lane];
      if (current < ceiling[lane]) scheduler.setLimits({ [lane]: current + 1 });
    },
    overload(lane, retryAfterMs) {
      healthy[lane] = 0;
      const current = scheduler.limits()[lane];
      const lowest = ++streak[lane] >= DEEP_AFTER ? deepFloor[lane] : floor[lane];
      const next = Math.max(lowest, Math.floor(current / 2));
      if (next < current) scheduler.setLimits({ [lane]: next });
      // The screen lane slows down but never stops: the person is waiting on it. Only background
      // work pauses, with jitter so devices do not resume in step.
      if (lane !== 'background') return;
      const base = Math.min(MAX_PAUSE_MS, retryAfterMs ?? BASE_PAUSE_MS);
      scheduler.pauseLane(lane, base * (0.5 + random()));
    },
  };
}
