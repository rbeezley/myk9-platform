/**
 * MYK9-3224: the scheduling layer of the Supabase client's fetch chain:
 * `stepUp( coalesce( scheduled( readDeadline( fetch ) ) ) )`. It sits above the read deadline so
 * time spent queued never spends the 30 s budget, which starts when the request is dispatched.
 * Coalescing sits above it so a duplicate read never takes a queue slot.
 *
 * Writes, auth and other services are never queued: they are only counted. A finished read
 * tells the pressure controller whether the server is healthy.
 */
import { isReadDeadlineTimeout } from '../readDeadlineFetch';
import { classifyRequest, laneOf, READ_CLASSES, type ReadClass } from './requestClass';
import type { PressureController } from './pressureController';
import type { RequestScheduler } from './requestScheduler';
import type { RequestStats } from './requestStats';

type Fetch = typeof fetch;

const isOverloadStatus = (status: number): boolean => status === 429 || status >= 500;

function retryAfterMs(res: Response): number | null {
  const header = res.headers?.get('Retry-After') ?? null;
  const seconds = header === null ? NaN : parseInt(header, 10);
  return Number.isFinite(seconds) ? Math.max(0, seconds) * 1000 : null;
}

/** A caller's own abort says nothing about the server; a timeout or network failure does. */
function isOverloadError(error: unknown): boolean {
  if (isReadDeadlineTimeout(error)) return true;
  return error instanceof TypeError;
}

export function createScheduledFetch(
  baseFetch: Fetch,
  scheduler: RequestScheduler,
  stats: RequestStats,
  pressure?: PressureController
): Fetch {
  return async (input, init) => {
    const { cls, init: cleanInit } = classifyRequest(input, init);
    if (!READ_CLASSES.includes(cls as ReadClass)) {
      stats.started(cls, 0, false);
      try {
        return await baseFetch(input, cleanInit);
      } finally {
        stats.finished(cls);
      }
    }
    const readClass = cls as ReadClass;
    const lane = laneOf(readClass);
    const signal = cleanInit?.signal ?? (input instanceof Request ? input.signal : undefined);
    return scheduler.run(
      readClass,
      async () => {
        try {
          const res = await baseFetch(input, cleanInit);
          if (isOverloadStatus(res.status)) pressure?.overload(lane, retryAfterMs(res));
          else pressure?.ok(lane);
          return res;
        } catch (error) {
          if (isOverloadError(error)) pressure?.overload(lane);
          throw error;
        }
      },
      signal
    );
  };
}
