import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { subscribeToShowChanges } from '@/features/show-live-sync/showChangeSignal';
import { buildExhibitorDogs, type ShowDogLimitedRow } from './exhibitorDogIndex';
import type { UseAtShowStaffDogsResult } from './useAtShowStaffDogs';

/**
 * The show's dogs for an exhibitor (MYK9-1517): an online-only read of
 * `show_dogs_limited_view`, a server function that returns only the approved
 * columns and nothing at all to a caller without an entry or passcode for the show.
 * Exhibitor RLS limits the replica to their own entries, so the replica cannot
 * serve this list; favorited dogs' alerts still work offline through the shared
 * favorites sync.
 *
 * `rpc` is narrowed structurally: the function is newer than the generated types.
 */
type LimitedViewRpc = (
  fn: 'show_dogs_limited_view',
  args: { p_show_id: string; p_offset: number; p_limit: number }
) => Promise<{ data: ShowDogLimitedRow[] | null; error: unknown }>;

/** The function returns at most this many rows per call (PostgREST's max_rows). */
const PAGE_SIZE = 1000;
/** A runaway guard: 50 pages is 50,000 class entries, far past any show. */
const MAX_PAGES = 50;
/**
 * Backstop poll (MYK9-2594): every read pages the whole show's dogs, so the safety net is slow.
 * Changes arrive sooner through the show's change broadcast below.
 */
const REFRESH_MS = 5 * 60_000;
/**
 * After a change broadcast, re-read at most once per window. The broadcast carries only the table,
 * so every check-in on show day signals too: a short window would page the whole show more often
 * than the old 30-second poll. One minute keeps check-ins and run order fresh at half that rate.
 */
const SIGNAL_REFRESH_MS = 60_000;
/** Up to this much more per device, drawn once per mount, so phones do not read in lockstep. */
const SIGNAL_JITTER_MS = 20_000;

export function useAtShowExhibitorDogs(showId: string | undefined): UseAtShowStaffDogsResult {
  const queryClient = useQueryClient();
  // A change to the show's entries or classes (a dog added, moved, checked in) broadcasts on the
  // shared per-show channel; re-read this list once per window. Paperwork prints do not touch it.
  useEffect(() => {
    if (!showId) return undefined;
    const queryKey = ['at-show', 'exhibitor-dogs', showId];
    // Every phone hears the same broadcast at once; a per-device offset keeps their whole-show
    // reads from landing together (the showNudgeGate convention, wider because each read is big).
    const delay = SIGNAL_REFRESH_MS + Math.floor(Math.random() * SIGNAL_JITTER_MS);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let staleWhileHidden = false;
    const unsubscribe = subscribeToShowChanges(showId, signal => {
      if (signal.table === 'paperwork_prints' || timer) return;
      timer = setTimeout(() => {
        timer = null;
        // A hidden tab only marks the list stale; it re-reads once when the exhibitor comes back.
        const hidden = document.visibilityState === 'hidden';
        staleWhileHidden ||= hidden;
        void queryClient.invalidateQueries({ queryKey, refetchType: hidden ? 'none' : 'active' });
      }, delay);
    });
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !staleWhileHidden) return;
      staleWhileHidden = false;
      void queryClient.invalidateQueries({ queryKey });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [queryClient, showId]);
  const query = useQuery({
    queryKey: ['at-show', 'exhibitor-dogs', showId],
    queryFn: async () => {
      const rpc = supabase.rpc.bind(supabase) as unknown as LimitedViewRpc;
      // Page until a short page returns, so a big show is never silently truncated.
      const rows: ShowDogLimitedRow[] = [];
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const { data, error } = await rpc('show_dogs_limited_view', {
          p_show_id: showId as string,
          p_offset: page * PAGE_SIZE,
          p_limit: PAGE_SIZE,
        });
        if (error) throw error;
        rows.push(...(data ?? []));
        if ((data?.length ?? 0) < PAGE_SIZE) return rows;
      }
      throw new Error('show_dogs_limited_view returned more pages than expected');
    },
    enabled: !!showId,
    // Offline must fail fast into the "needs a connection" state, not pause forever.
    networkMode: 'always',
    staleTime: REFRESH_MS,
    // Check-ins and run order change all day; keep an open page current.
    refetchInterval: REFRESH_MS,
    // Deliberate opt-out: refetch on reconnect only once the data is 5 minutes old, so a flapping
    // connection does not re-page the whole show. Without this line the app default would
    // refetch this `networkMode: 'always'` query on every reconnect (MYK9-2595). Do not remove.
    refetchOnReconnect: true,
    retry: false,
  });
  const dogs = useMemo(() => (query.data ? buildExhibitorDogs(query.data) : []), [query.data]);
  return {
    dogs,
    showName: '',
    isLoading: query.isLoading,
    isComplete: true,
    loadFailed: query.isError,
    onRetry: () => {
      void query.refetch();
    },
  };
}
