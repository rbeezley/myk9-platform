import type { QueryClient } from '@tanstack/react-query';
import { getHandlerPeopleHydrationRevision } from '@/services/database/entries/handlerHydration';

/**
 * MYK9-3266: the network halves of `hydrateReportEntries` (handler junior profiles, catalog dog
 * profiles, dog registrations) kept between re-reads of one show.
 *
 * Before this, every replica notice (a score writes entries) re-ran all three reads for the whole
 * show: 16 to 20 requests per change per open Show Desk on a 500-entry show. The people and dog
 * data those reads return does not change when a score does, so a re-read now reuses the last
 * complete answer when it still covers every entry, and asks the server only when:
 *
 * - a new entry or a new handler on an entry appears (the cached read does not cover it),
 * - dogs or dog registrations changed on this device's replica (`invalidateDogReads`),
 * - handler people finished hydrating (the people revision moved),
 * - the answer is older than `MAX_AGE_MS`, so a change made elsewhere that this device's replica
 *   never hears of (a handler or owner renamed online) still arrives within minutes.
 *
 * Only a COMPLETE read is kept: an incomplete one is asked again every time, as before.
 *
 * Reports and Show Desk share one cache per show (both hooks pass `getReportHydrationCache`), so
 * the card's print fingerprint and the PDF still hydrate from the same answers (MYK9-2103).
 * The cache hangs off the QueryClient, not module scope, so each test's client starts empty.
 */
export const REPORT_HYDRATION_MAX_AGE_MS = 5 * 60 * 1000;

interface CachedRead<T> {
  /** The keys the read was asked for (entry:handler pairs, or dog ids). */
  keys: ReadonlySet<string>;
  value: T;
  readAt: number;
  peopleRevision: number;
}

type Slot = 'handlers' | 'catalog' | 'registrations';

export interface ReportHydrationCache {
  /**
   * The cached answer for `keys` under `slot`, or a fresh one from `fetch`. `isComplete` decides
   * whether a fresh answer may be kept.
   */
  read<T>(
    slot: Slot,
    keys: readonly string[],
    fetch: () => Promise<T>,
    isComplete: (value: T) => boolean
  ): Promise<T>;
  /** Dogs or dog registrations changed: the catalog and registration answers are stale. */
  invalidateDogReads(): void;
}

export function createReportHydrationCache(now: () => number = Date.now): ReportHydrationCache {
  const reads = new Map<Slot, CachedRead<unknown>>();
  // Bumped by every invalidation; a read that started before one is not kept, because it may
  // have been answered before the change it would now hide.
  let generation = 0;

  return {
    async read<T>(
      slot: Slot,
      keys: readonly string[],
      fetch: () => Promise<T>,
      isComplete: (value: T) => boolean
    ): Promise<T> {
      const peopleRevision = getHandlerPeopleHydrationRevision();
      const cached = reads.get(slot) as CachedRead<T> | undefined;
      if (
        cached &&
        cached.peopleRevision === peopleRevision &&
        now() - cached.readAt < REPORT_HYDRATION_MAX_AGE_MS &&
        keys.every(key => cached.keys.has(key))
      ) {
        return cached.value;
      }
      const startedAt = now();
      const startedGeneration = generation;
      const value = await fetch();
      if (
        isComplete(value) &&
        startedGeneration === generation &&
        getHandlerPeopleHydrationRevision() === peopleRevision
      ) {
        reads.set(slot, { keys: new Set(keys), value, readAt: startedAt, peopleRevision });
      } else if (!isComplete(value)) {
        reads.delete(slot);
      }
      return value;
    },
    invalidateDogReads() {
      generation += 1;
      reads.delete('catalog');
      reads.delete('registrations');
    },
  };
}

const cachesByClient = new WeakMap<QueryClient, Map<string, ReportHydrationCache>>();

/** The one hydration cache for `showId` on this QueryClient. */
export function getReportHydrationCache(
  queryClient: QueryClient,
  showId: string
): ReportHydrationCache {
  let byShow = cachesByClient.get(queryClient);
  if (!byShow) {
    byShow = new Map();
    cachesByClient.set(queryClient, byShow);
  }
  let cache = byShow.get(showId);
  if (!cache) {
    // One show at a time: a secretary moving to another show drops the last one's answers.
    byShow.clear();
    cache = createReportHydrationCache();
    byShow.set(showId, cache);
  }
  return cache;
}
