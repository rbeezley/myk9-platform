import { features } from '@/config/features';
import { createCoalescingFetch } from './coalesceReads';
import { createScheduledFetch } from './createScheduledFetch';
import { createPressureController } from './pressureController';
import { createRequestScheduler, type SchedulerLimits } from './requestScheduler';
import { createRequestStats, type RequestStats } from './requestStats';

/** One scheduler per device (module scope is the device here; every client shares it). */
export const requestStats: RequestStats = createRequestStats();

/**
 * Starting caps from docs/plan-request-scheduler.md (simulation, 2026-12-19): the pressure
 * controller lowers them toward the floor on overload and grows them back when reads are healthy.
 * KILL SWITCH features.requestScheduler = false: no cap and no pressure control (counters only).
 */
export const SCHEDULER_CEILING: SchedulerLimits = { screen: 4, background: 3 };
export const SCHEDULER_FLOOR: SchedulerLimits = { screen: 2, background: 1 };

export const requestScheduler = createRequestScheduler({
  limits: features.requestScheduler
    ? SCHEDULER_CEILING
    : { screen: Infinity, background: Infinity },
  stats: requestStats,
});

const pressure = features.requestScheduler
  ? createPressureController({
      scheduler: requestScheduler,
      ceiling: SCHEDULER_CEILING,
      floor: SCHEDULER_FLOOR,
    })
  : undefined;

export const withRequestScheduler = (baseFetch: typeof fetch): typeof fetch => {
  const scheduled = createScheduledFetch(baseFetch, requestScheduler, requestStats, pressure);
  return features.requestScheduler ? createCoalescingFetch(scheduled) : scheduled;
};

if (typeof window !== 'undefined') {
  (window as unknown as { __myk9RequestStats?: unknown }).__myk9RequestStats = {
    snapshot: requestStats.snapshot,
    reset: requestStats.reset,
  };
}

export { PRIORITY_HEADER } from './requestClass';
