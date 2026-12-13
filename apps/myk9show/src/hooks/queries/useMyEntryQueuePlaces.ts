import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { cacheStrategies } from '@/lib/queryClient';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { parseClaimState, type ClaimState } from '@myk9/ringside/run-queue';
import { subscribeToShowChanges } from '@/features/show-live-sync/showChangeSignal';
import { useShowChannelsLive } from '@/hooks/useShowChannelsLive';
import {
  useEntriesReplicaInvalidation,
  type ReplicaChangeSource,
} from './useEntriesReplicaInvalidation';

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

// The generated Database types gain this RPC at the post-push types regen; a
// narrow client keeps the call typed until then (premiumPublishCoordinator).
interface QueuePlacesRpcClient {
  rpc: (
    functionName: 'get_my_entry_queue_places',
    args: { p_entry_ids: string[] }
  ) => Promise<{ data: unknown; error: unknown }>;
}

export async function fetchMyEntryQueuePlaces(entryIds: readonly string[]): Promise<QueuePlaces> {
  const { data, error } = await (supabase as unknown as QueuePlacesRpcClient).rpc(
    'get_my_entry_queue_places',
    { p_entry_ids: [...entryIds] }
  );
  if (error) throw error;
  const places = new Map<string, QueuePlace>();
  for (const row of Array.isArray(data) ? data : []) {
    const {
      entry_id: entryId,
      place,
      claim_state: claimState,
    } = (row ?? {}) as { entry_id?: unknown; place?: unknown; claim_state?: unknown };
    if (typeof entryId === 'string' && typeof place === 'number' && place >= 1) {
      // A claim the client does not recognise is not a live count: read it as stale.
      places.set(entryId, { place, claimState: parseClaimState(claimState) ?? 'stale' });
    }
  }
  return places;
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
  query: QueuePlacesQueryState & { dataUpdatedAt: number },
  isOnline: boolean
): QueuePlacesWithFreshness {
  const places = settledQueuePlaces(query, isOnline);
  const settled = places !== NO_PLACES && query.dataUpdatedAt > 0;
  return { places: settled ? places : NO_PLACES, updatedAt: settled ? query.dataUpdatedAt : null };
}

/** Poll cadence for the RPC when the show's live channel is not connected; replica changes refresh it sooner. */
export const QUEUE_PLACES_REFETCH_MS = 60_000;
/** Folds the replica's leading + trailing notices (and a sync burst) into one RPC. */
export const QUEUE_PLACES_REPLICA_COALESCE_MS = 1_000;
/**
 * While the live channel is connected: how often a place is re-counted even with
 * no signal. The server turns a quiet ring's claim from live to stale by elapsed
 * time (10 min), which no row change announces, so this stays well inside it.
 */
export const QUEUE_PLACES_LIVE_BACKSTOP_MS = 180_000;
/**
 * Another exhibitor's dog entering the ring or finishing moves a place without
 * changing this device's own entries, so the show's entries broadcast also
 * re-counts, at most once per window to keep a busy ring from fanning out.
 */
export const QUEUE_PLACES_BROADCAST_COALESCE_MS = 10_000;
/** Query key prefix shared by every queue-places query (see the key in the hook). */
const QUEUE_PLACES_KEY = 'my-entry-queue-places';

const NO_SHOW_IDS: readonly string[] = [];
const NO_SOURCES: readonly ReplicaChangeSource[] = [];

/** The show's entries broadcast as a change source for `useEntriesReplicaInvalidation`. */
function showEntriesBroadcast(showId: string): ReplicaChangeSource {
  return {
    subscribe: callback =>
      subscribeToShowChanges(showId, signal => {
        if (signal.table === 'entries') callback();
      }),
  };
}

export function useMyEntryQueuePlacesWithFreshness(
  entryIds: readonly string[],
  showId?: string
): QueuePlacesWithFreshness {
  const { user } = useAuthContext();
  const isOnline = useIsOnline();
  const ids = useMemo(() => [...new Set(entryIds)].sort(), [entryIds]);
  const key = ids.join(',');
  // MYK9-3020: while the show's live channel is SUBSCRIBED, the replica-change
  // refresh and the show's entries broadcast (both below) carry freshness, so the
  // 60 s timer slows to a 3 min backstop (MYK9-1306 pattern). Any other state, or
  // no show given, keeps the 60 s fallback.
  const showIds = useMemo(() => (showId ? [showId] : NO_SHOW_IDS), [showId]);
  const channelLive = useShowChannelsLive(showIds);

  const query = useQuery({
    queryKey: [QUEUE_PLACES_KEY, user?.id ?? 'anonymous', key] as const,
    queryFn: () => fetchMyEntryQueuePlaces(ids),
    enabled: !!user && ids.length > 0 && isOnline,
    ...cacheStrategies.realtime,
    // Server-only on purpose (MYK9-1368): the RPC is authoritative for OTHER
    // exhibitors' positions, which the replica cannot count. The ring moves on
    // its own, so re-count each minute while the page is visible and the live
    // channel is down, and at once (below) when a score or check-in reaches
    // this device. `dataUpdatedAt` stays the time of the last real answer.
    refetchInterval: channelLive ? QUEUE_PLACES_LIVE_BACKSTOP_MS : QUEUE_PLACES_REFETCH_MS,
  });

  useEntriesReplicaInvalidation(
    [[QUEUE_PLACES_KEY, user?.id ?? 'anonymous']],
    QUEUE_PLACES_REPLICA_COALESCE_MS
  );

  const broadcastSources = useMemo(
    () => (showId ? [showEntriesBroadcast(showId)] : NO_SOURCES),
    [showId]
  );
  useEntriesReplicaInvalidation(
    [[QUEUE_PLACES_KEY, user?.id ?? 'anonymous']],
    QUEUE_PLACES_BROADCAST_COALESCE_MS,
    broadcastSources
  );

  return settledQueuePlacesWithFreshness(query, isOnline);
}

export function useMyEntryQueuePlaces(entryIds: readonly string[], showId?: string): QueuePlaces {
  return useMyEntryQueuePlacesWithFreshness(entryIds, showId).places;
}
