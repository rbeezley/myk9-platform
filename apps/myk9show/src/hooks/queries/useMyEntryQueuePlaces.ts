import { useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { cacheStrategies } from '@/lib/queryClient';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { parseClaimState, type ClaimState } from '@myk9/ringside/run-queue';
import { useShowChannelsLive } from '@/hooks/useShowChannelsLive';
import { replicatedEntriesTable } from '@/services/replication';
import { queuePlacesScopeSignature } from './queuePlacesScope';
import { createQueuePlacesBatch } from './queuePlacesBatch';

/**
 * MYK9-995: the caller's place in line for their own entries, counted on the
 * server by `get_my_entry_queue_places`.
 *
 * Exhibitor surfaces hold only their own rows, so they cannot count a place
 * (see `ownEntryQueueState`); the RPC counts it against the same waiting queue
 * ringside uses and returns a number per OWN entry, nothing about anyone else.
 *
 * Online-only, and a place is a claim about right now: it is offered only from
 * a settled answer for exactly these entries while online. Offline, paused,
 * loading, placeholder (the previous key's rows) or failed all yield an empty
 * map, and the caller keeps its state label ("Waiting"). A stale "Next up" is
 * worse than no place at all.
 */

/**
 * A place in line and whether it may be shown as a live count (MYK9-1970). The server
 * decides (`claim_state`, MYK9-1969): `paper` is a position in the running order only,
 * `stale` may be out of date. No surface decides this for itself.
 */
export interface QueuePlace {
  place: number;
  claimState: ClaimState;
}

/** Entry id -> its place. Only waiting entries with a set run order appear. */
export type QueuePlaces = ReadonlyMap<string, QueuePlace>;

const NO_PLACES: QueuePlaces = new Map();

/**
 * MYK9-3080: how far through its class an own entry's class is. A count of runs that are
 * finished, whatever their result; no outcome and no other exhibitor's data. `claimState` is the
 * CLASS's (live | paper | stale), so a surface shows the count only when it is `live`.
 */
export interface ClassProgress {
  finished: number;
  total: number;
  claimState: ClaimState;
}

/** Own entry id -> its class's progress. Absent when the server did not answer it. */
export type ClassProgressByEntry = ReadonlyMap<string, ClassProgress>;

const NO_CLASS_PROGRESS: ClassProgressByEntry = new Map();

/** One answer of `get_my_entry_queue_places`: the places and the class progress, one read. */
export interface QueueAnswer {
  places: QueuePlaces;
  classProgress: ClassProgressByEntry;
}

// The generated Database types gain this RPC at the post-push types regen; a
// narrow client keeps the call typed until then (premiumPublishCoordinator).
interface QueuePlacesRpcClient {
  rpc: (
    functionName: 'get_my_entry_queue_places',
    args: { p_entry_ids: string[] }
  ) => Promise<{ data: unknown; error: unknown }>;
}

const askInOneRequest = createQueuePlacesBatch(async ids => {
  const { data, error } = await (supabase as unknown as QueuePlacesRpcClient).rpc(
    'get_my_entry_queue_places',
    { p_entry_ids: ids }
  );
  if (error) throw error;
  return Array.isArray(data) ? data : [];
});

export async function fetchMyEntryQueueAnswer(entryIds: readonly string[]): Promise<QueueAnswer> {
  const wanted = new Set(entryIds);
  const rows = (await askInOneRequest(entryIds)).flat();
  const places = new Map<string, QueuePlace>();
  const classProgress = new Map<string, ClassProgress>();
  for (const row of rows) {
    const {
      entry_id: entryId,
      place,
      claim_state: claimState,
      class_finished: finished,
      class_total: total,
      class_claim_state: classClaimState,
    } = (row ?? {}) as {
      entry_id?: unknown;
      place?: unknown;
      claim_state?: unknown;
      class_finished?: unknown;
      class_total?: unknown;
      class_claim_state?: unknown;
    };
    // The request is shared (MYK9-3605): keep only this asker's entries.
    if (typeof entryId !== 'string' || !wanted.has(entryId)) continue;
    if (typeof place === 'number' && place >= 1) {
      // A claim the client does not recognise is not a live count: read it as stale.
      places.set(entryId, { place, claimState: parseClaimState(claimState) ?? 'stale' });
    }
    // An older server has no class columns: no progress, never a guess. A count that cannot be
    // right (finished above total, nothing expected) is no count.
    if (
      typeof finished === 'number' &&
      typeof total === 'number' &&
      total >= 1 &&
      finished >= 0 &&
      finished <= total
    ) {
      classProgress.set(entryId, {
        finished,
        total,
        claimState: parseClaimState(classClaimState) ?? 'stale',
      });
    }
  }
  return { places, classProgress };
}

export async function fetchMyEntryQueuePlaces(entryIds: readonly string[]): Promise<QueuePlaces> {
  return (await fetchMyEntryQueueAnswer(entryIds)).places;
}

/** The server's claim state per own entry; empty when it cannot be read (offline, failed). */
export async function readOwnClaimStates(
  entryIds: readonly string[]
): Promise<Map<string, ClaimState>> {
  const claims = new Map<string, ClaimState>();
  if (entryIds.length === 0) return claims;
  try {
    for (const [entryId, answer] of await fetchMyEntryQueuePlaces(entryIds)) {
      claims.set(entryId, answer.claimState);
    }
  } catch {
    // The caller falls back to what the class row says.
  }
  return claims;
}

/** What the query may honestly say, given its state. */
export interface QueuePlacesQueryState {
  data: QueuePlaces | undefined;
  isPlaceholderData: boolean;
  fetchStatus: 'fetching' | 'paused' | 'idle';
  isError: boolean;
}

export function settledQueuePlaces(query: QueuePlacesQueryState, isOnline: boolean): QueuePlaces {
  if (!isOnline || query.isError || query.isPlaceholderData) return NO_PLACES;
  if (query.fetchStatus === 'paused') return NO_PLACES;
  return query.data ?? NO_PLACES;
}

/** The settled places plus when that answer landed (`null` = no confirmed answer). */
export interface QueuePlacesWithFreshness {
  places: QueuePlaces;
  /** MYK9-3080: class progress per own entry, settled exactly as `places` is (empty otherwise). */
  classProgress: ClassProgressByEntry;
  /** `dataUpdatedAt` of the settled answer; null whenever `places` is the empty fallback. */
  updatedAt: number | null;
}

/**
 * `settledQueuePlaces` plus the moment the answer landed, so a surface can say
 * how fresh a place in line is. A place offered with no timestamp is a number
 * with no freshness, so an unsettled query (offline, paused, placeholder,
 * failed, unanswered) reports `null`, and so does a timestamp of 0.
 */
export function settledQueuePlacesWithFreshness(
  query: QueuePlacesQueryState & {
    dataUpdatedAt: number;
    classProgress?: ClassProgressByEntry | undefined;
  },
  isOnline: boolean
): QueuePlacesWithFreshness {
  const places = settledQueuePlaces(query, isOnline);
  const settled = places !== NO_PLACES && query.dataUpdatedAt > 0;
  return {
    places: settled ? places : NO_PLACES,
    classProgress: settled ? (query.classProgress ?? NO_CLASS_PROGRESS) : NO_CLASS_PROGRESS,
    updatedAt: settled ? query.dataUpdatedAt : null,
  };
}

/** Poll cadence for the RPC when the show's live channel is not connected; replica changes refresh it sooner. */
export const QUEUE_PLACES_REFETCH_MS = 60_000;
/** Folds the replica's leading + trailing notices (and a sync burst) into one RPC. */
export const QUEUE_PLACES_REPLICA_COALESCE_MS = 1_000;
/**
 * While the show's live channel is connected the poll slows to this (MYK9-3020).
 * Signals cannot stand in for it: another exhibitor's progress, a class switching
 * to paper and the server's time-based live-to-stale change all move a place
 * without changing this device's rows. It stays well inside the 10 min stale limit.
 */
export const QUEUE_PLACES_LIVE_REFETCH_MS = 120_000;
/** Query key prefix shared by every queue-places query (see the key in the hook). */
const QUEUE_PLACES_KEY = 'my-entry-queue-places';

const NO_SHOW_IDS: readonly string[] = [];

export function useMyEntryQueuePlacesWithFreshness(
  entryIds: readonly string[],
  showId?: string
): QueuePlacesWithFreshness {
  const { user } = useAuthContext();
  const isOnline = useIsOnline();
  const ids = useMemo(() => [...new Set(entryIds)].sort(), [entryIds]);
  const key = ids.join(',');
  // MYK9-3020: while the show's live channel is SUBSCRIBED the poll slows to
  // 2 min (the replica-change refresh below still fires at once). Any other
  // state, or no show given, keeps the 60 s fallback.
  const showIds = useMemo(() => (showId ? [showId] : NO_SHOW_IDS), [showId]);
  const channelLive = useShowChannelsLive(showIds);

  const query = useQuery({
    queryKey: [QUEUE_PLACES_KEY, user?.id ?? 'anonymous', key] as const,
    queryFn: () => fetchMyEntryQueueAnswer(ids),
    enabled: !!user && ids.length > 0 && isOnline,
    ...cacheStrategies.realtime,
    // Server-only on purpose (MYK9-1368): the RPC is authoritative for OTHER
    // exhibitors' positions, which the replica cannot count. The ring moves on
    // its own, so re-count each minute while the page is visible and the live
    // channel is down, and at once (below) when a score or check-in reaches
    // this device. `dataUpdatedAt` stays the time of the last real answer.
    refetchInterval: channelLive ? QUEUE_PLACES_LIVE_REFETCH_MS : QUEUE_PLACES_REFETCH_MS,
  });

  useQueuePlacesReplicaInvalidation(user?.id ?? 'anonymous', ids, key);

  return settledQueuePlacesWithFreshness(
    {
      data: query.data?.places,
      classProgress: query.data?.classProgress,
      isPlaceholderData: query.isPlaceholderData,
      fetchStatus: query.fetchStatus,
      isError: query.isError,
      dataUpdatedAt: query.dataUpdatedAt,
    },
    isOnline
  );
}

export function useMyEntryQueuePlaces(entryIds: readonly string[], showId?: string): QueuePlaces {
  return useMyEntryQueuePlacesWithFreshness(entryIds, showId).places;
}

/**
 * Re-count when the entries replica changes in a class this phone is waiting in (MYK9-3265).
 *
 * Notices are coalesced as before (one RPC per window). When the window closes the watched
 * classes' rows are compared with the last time this ran: a change elsewhere in the show moves
 * nobody's place here, so it asks nothing. Whenever the scope cannot be decided (the first
 * notice after mount or a change of entries, rows not handed over, an own entry not in the
 * replica) it re-counts, as it always did.
 * The poll above still covers what no replica row shows (another exhibitor's progress, the
 * time-based live-to-stale change).
 */
function useQueuePlacesReplicaInvalidation(
  userId: string,
  ids: readonly string[],
  key: string
): void {
  const queryClient = useQueryClient();
  const idsRef = useRef(ids);
  const baselineRef = useRef<string | null>(null);
  useEffect(() => {
    idsRef.current = ids;
  });
  useEffect(() => {
    // A different set of entries is a different question: the next notice decides afresh.
    baselineRef.current = null;
  }, [key]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latestRows: unknown;
    const schedule = (rows?: unknown) => {
      latestRows = rows;
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        const signature = queuePlacesScopeSignature(latestRows, idsRef.current);
        const unchanged = signature !== null && signature === baselineRef.current;
        baselineRef.current = signature;
        if (unchanged) {
          // Other entry sets cached for this account (a class the phone looked at earlier) may
          // hold a place this change moved: mark them stale without refetching anything, so
          // coming back to them re-counts instead of showing a place that is out of date.
          const currentKey = idsRef.current.join(',');
          void queryClient.invalidateQueries({
            queryKey: [QUEUE_PLACES_KEY, userId],
            refetchType: 'none',
            predicate: query => query.queryKey[2] !== currentKey,
          });
          return;
        }
        void queryClient.invalidateQueries({ queryKey: [QUEUE_PLACES_KEY, userId] });
      }, QUEUE_PLACES_REPLICA_COALESCE_MS);
    };
    const unsubscribe = (
      replicatedEntriesTable as unknown as {
        subscribe(callback: (rows?: unknown) => void, options: { emitCurrent: false }): () => void;
      }
    ).subscribe(schedule, { emitCurrent: false });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [queryClient, userId]);
}
