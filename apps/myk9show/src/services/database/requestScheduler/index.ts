import { createScheduledFetch } from './createScheduledFetch';
import { createRequestScheduler } from './requestScheduler';
import { createRequestStats, type RequestStats } from './requestStats';

/** One scheduler per device (module scope is the device here; every client shares it). */
export const requestStats: RequestStats = createRequestStats();

// Observe-only (MYK9-3224 PR A): no limit until the measured values are chosen.
export const requestScheduler = createRequestScheduler({
  limits: { screen: Infinity, background: Infinity },
  stats: requestStats,
});

export const withRequestScheduler = (baseFetch: typeof fetch): typeof fetch =>
  createScheduledFetch(baseFetch, requestScheduler, requestStats);

if (typeof window !== 'undefined') {
  (window as unknown as { __myk9RequestStats?: unknown }).__myk9RequestStats = {
    snapshot: requestStats.snapshot,
    reset: requestStats.reset,
  };
}

export { PRIORITY_HEADER } from './requestClass';
