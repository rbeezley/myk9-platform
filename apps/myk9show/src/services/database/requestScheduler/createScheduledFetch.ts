/**
 * MYK9-3224: the scheduling layer of the Supabase client's fetch chain:
 * `stepUp( scheduled( readDeadline( fetch ) ) )`. It sits above the read deadline so time spent
 * queued never spends the 30 s budget, which starts when the request is dispatched.
 *
 * PR A runs it observe-only: every request is classified and counted, none is delayed.
 */
import { classifyRequest, READ_CLASSES, type ReadClass } from './requestClass';
import type { RequestScheduler } from './requestScheduler';
import type { RequestStats } from './requestStats';

type Fetch = typeof fetch;

export function createScheduledFetch(
  baseFetch: Fetch,
  scheduler: RequestScheduler,
  stats: RequestStats
): Fetch {
  return async (input, init) => {
    const { cls, init: cleanInit } = classifyRequest(input, init);
    if (!READ_CLASSES.includes(cls as ReadClass)) {
      // Writes, auth and everything else are never queued; they are only counted.
      stats.started(cls, 0, false);
      try {
        return await baseFetch(input, cleanInit);
      } finally {
        stats.finished(cls);
      }
    }
    const signal = cleanInit?.signal ?? (input instanceof Request ? input.signal : undefined);
    return scheduler.run(cls as ReadClass, () => baseFetch(input, cleanInit), signal);
  };
}
