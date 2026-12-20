import { onAccountBoundary } from '@/lib/accountBoundary';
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
 * The answers live only while a reader holds the cache (`holdReportHydrationCache`): when the
 * last Show Desk / Reports reader of a show unmounts, they are dropped, because nothing listens
 * for dog changes after that. Readers mounted together share one cache per show, so the card's
 * print fingerprint and the PDF hydrate from the same answers (MYK9-2103). A change of signed-in
 * account drops every answer (owner addresses and junior flags belong to the account that read
 * them). A first read or an explicit retry asks the server (`fresh`) and refreshes the answer;
 * only re-reads started by a replica notice reuse it.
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
    isComplete: (value: T) => boolean,
    fresh?: boolean
  ): Promise<T>;
  /** Dogs or dog registrations changed: the catalog and registration answers are stale. */
  invalidateDogReads(): void;
  /** Drop every answer, and any read in flight. */
  clear(): void;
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
      isComplete: (value: T) => boolean,
      fresh = false
    ): Promise<T> {
      const peopleRevision = getHandlerPeopleHydrationRevision();
      const cached = reads.get(slot) as CachedRead<T> | undefined;
      if (
        !fresh &&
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
    clear() {
      generation += 1;
      reads.clear();
    },
  };
}

/** A view of `cache` whose reads always ask the server, and keep the fresh answer. */
export function freshReads(cache: ReportHydrationCache): ReportHydrationCache {
  return {
    read: (slot, keys, fetch, isComplete) => cache.read(slot, keys, fetch, isComplete, true),
    invalidateDogReads: () => cache.invalidateDogReads(),
    clear: () => cache.clear(),
  };
}

interface HeldCache {
  cache: ReportHydrationCache;
  holders: number;
}

const cachesByShow = new Map<string, HeldCache>();

// A new account must never be served the last account's answers.
onAccountBoundary(() => {
  for (const held of cachesByShow.values()) held.cache.clear();
});

/** The one hydration cache for `showId`. Its answers last only while a reader holds it. */
export function getReportHydrationCache(showId: string): ReportHydrationCache {
  let held = cachesByShow.get(showId);
  if (!held) {
    held = { cache: createReportHydrationCache(), holders: 0 };
    cachesByShow.set(showId, held);
  }
  return held.cache;
}

/**
 * Count a reader of `showId`'s cache until the returned release runs. The last release drops the
 * answers: with no reader mounted, no one hears dog changes, so they cannot be trusted later.
 */
export function holdReportHydrationCache(showId: string): () => void {
  getReportHydrationCache(showId);
  const held = cachesByShow.get(showId)!;
  held.holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    held.holders -= 1;
    // After the current commit, so a reader that lets go and takes hold again in one commit
    // (React StrictMode's effect replay) keeps the answer its first read is fetching.
    queueMicrotask(() => {
      if (held.holders === 0) held.cache.clear();
    });
  };
}
