/**
 * MYK9-3224: additive-increase / multiplicative-decrease control of the per-device caps
 * (docs/plan-request-scheduler.md, "Overload and retry storms").
 *
 * Overload (5xx, 429, a read-deadline timeout, a network failure) halves the lane's cap down to
 * its floor and (background only) pauses the lane for the server's Retry-After or 2 s, scaled by a random 0.5 to
 * 1.5 so devices never retry in step. After `GROW_AFTER` healthy answers the cap grows by one,
 * back to its ceiling. The screen lane's floor is 2, so the open screen always progresses.
 */
import type { Lane } from './requestClass';
import type { RequestScheduler, SchedulerLimits } from './requestScheduler';

export const GROW_AFTER = 10;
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
  random?: () => number;
}): PressureController {
  const { scheduler, ceiling, floor, random = Math.random } = options;
  const healthy: Record<Lane, number> = { screen: 0, background: 0 };
  return {
    ok(lane) {
      if (++healthy[lane] < GROW_AFTER) return;
      healthy[lane] = 0;
      const current = scheduler.limits()[lane];
      if (current < ceiling[lane]) scheduler.setLimits({ [lane]: current + 1 });
    },
    overload(lane, retryAfterMs) {
      healthy[lane] = 0;
      const current = scheduler.limits()[lane];
      const next = Math.max(floor[lane], Math.floor(current / 2));
      if (next < current) scheduler.setLimits({ [lane]: next });
      // The screen lane slows down but never stops: the person is waiting on it. Only background
      // work pauses, with jitter so devices do not resume in step.
      if (lane !== 'background') return;
      const base = Math.min(MAX_PAUSE_MS, retryAfterMs ?? BASE_PAUSE_MS);
      scheduler.pauseLane(lane, base * (0.5 + random()));
    },
  };
}
