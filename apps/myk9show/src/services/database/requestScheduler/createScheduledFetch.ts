/**
 * MYK9-3224: the scheduling layer of the Supabase client's fetch chain:
 * `stepUp( scheduled( readDeadline( fetch ) ) )`. It sits above the read deadline so
 * time spent queued never spends the 30 s budget, which starts when the request is dispatched.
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

const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

const isOverloadStatus = (status: number): boolean => status === 429 || status >= 500;

function retryAfterMs(res: Response): number | null {
  const header = res.headers?.get('Retry-After') ?? null;
  const seconds = header === null ? NaN : parseInt(header, 10);
  return Number.isFinite(seconds) ? Math.max(0, seconds) * 1000 : null;
}

/** A caller's own abort says nothing about the server; a timeout or network failure does. */
function isOverloadError(error: unknown, serverHasAnswered: boolean): boolean {
  // A failure with no network, a stalled-socket timeout included, is the device's problem, not the
  // server's: it must not throttle the lanes, or the reconnect starts from a halved cap.
  if (isOffline()) return false;
  if (isReadDeadlineTimeout(error)) return true;
  // Before the server has answered at all, a failure with no response is a down link, not load.
  return serverHasAnswered && error instanceof TypeError;
}

/**
 * A device the server has never answered, whose reads have now failed this many times with no
 * response at all, is on a link that carries nothing (venue Wi-Fi with no internet, while
 * `navigator.onLine` still says true). It is treated like an offline one (MYK9-3272).
 */
export const LINK_DOWN_AFTER = 2;

export function createScheduledFetch(
  baseFetch: Fetch,
  scheduler: RequestScheduler,
  stats: RequestStats,
  pressure?: PressureController
): Fetch {
  // Answers and no-response failures seen by this page load. The first answer ends the doubt.
  let serverHasAnswered = false;
  let noResponseFailures = 0;
  const linkLooksDown = () => !serverHasAnswered && noResponseFailures >= LINK_DOWN_AFTER;
  const watched = async (input: Parameters<Fetch>[0], init: Parameters<Fetch>[1]) => {
    try {
      const res = await baseFetch(input, init);
      serverHasAnswered = true;
      return res;
    } catch (error) {
      if (!serverHasAnswered && error instanceof TypeError) noResponseFailures++;
      throw error;
    }
  };
  return async (input, init) => {
    const { cls, init: cleanInit } = classifyRequest(input, init);
    // Offline, a read fails at once as it did before the scheduler, so sync marks the table failed
    // and retries on reconnect instead of waiting in a queue behind requests that cannot succeed.
    if (!READ_CLASSES.includes(cls as ReadClass) || isOffline() || linkLooksDown()) {
      stats.started(cls, 0, false);
      try {
        return await watched(input, cleanInit);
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
          const res = await watched(input, cleanInit);
          if (isOverloadStatus(res.status)) pressure?.overload(lane, retryAfterMs(res));
          else pressure?.ok(lane);
          return res;
        } catch (error) {
          if (isOverloadError(error, serverHasAnswered)) pressure?.overload(lane);
          throw error;
        }
      },
      signal
    );
  };
}
