// React Query hooks for database entry operations
// Entry Store Integration - React Query Implementation
import { useReconcileLocalPlacements } from '@/features/placements/useReconcileLocalPlacements';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EntryStatus } from '@/types/entry-lifecycle';
import {
  getEntriesByShow,
  getPublicEntriesByShow,
  getEntriesByDog,
  getEntriesByStatus,
  getEntriesForShow,
  searchEntries,
} from '@/services/database/entries';
import { readFirstOpenEntries } from '@/services/database/entries/secretaryServerFirst';
import type { SecretaryEntry } from '@/services/database/entries';
import { queryKeys, cacheStrategies } from '@/lib/queryClient';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useRefreshShowEntriesOnOpen } from './useRefreshShowEntriesOnOpen';

// Get entries by show ID
export const useEntriesByShowQuery = (showId: string, enabled = true) => {
  // Public show + styled-landing pages render this for logged-out visitors, who
  // no longer hold a broad SELECT on `entries`. Route anon through the
  // cascade-gated public view (safe columns only); authenticated callers keep
  // the full replication-backed read.
  const { user, loading } = useAuthContext();
  const isAnon = !user || user.is_anonymous === true;

  return useQuery({
    queryKey: [...queryKeys.showEntries(showId), isAnon ? 'public' : 'auth'],
    queryFn: async () => {
      if (isAnon) {
        const { data } = await getPublicEntriesByShow(showId);
        return data as unknown as Awaited<ReturnType<typeof getEntriesByShow>>['data'];
      }
      const { data, error } = await getEntriesByShow(showId);
      if (error) throw error;
      return data;
    },
    enabled: !!showId && enabled && !loading,
    ...cacheStrategies.moderate,
  });
};

/**
 * Canonical staff read for show-scoped entry work.
 *
 * Show Desk, Class Details, Setup → Classes, and Entry Management must share
 * this cache identity so a cold per-show replica cannot look populated on one
 * surface and confidently empty on another.
 */
export const useSecretaryShowEntriesQuery = (
  showId: string,
  enabled = true,
  options: {
    /**
     * Re-read the replica on every mount, as `useShowClassRows` does: a local write made while no
     * subscriber was mounted (an offline score fix) is otherwise hidden by a still-fresh cache.
     */
    rereadOnMount?: boolean;
  } = {}
) => {
  useRefreshShowEntriesOnOpen(showId, enabled);
  useReconcileLocalPlacements(showId, enabled);
  // MYK9-3860: what to show while a first-time device is still saving the show. A child of the
  // show's key, so the writes that refresh or patch the entries reach it too.
  const queryClient = useQueryClient();
  const firstOpen = useQuery({
    queryKey: queryKeys.showEntriesFirstOpen(showId),
    // A later read with nothing to preview keeps what is on screen: dropping it mid-save put the
    // skeleton back and closed whatever the secretary had open.
    queryFn: async () =>
      (await readFirstOpenEntries(showId)) ??
      queryClient.getQueryData<SecretaryEntry[]>(queryKeys.showEntriesFirstOpen(showId)) ??
      null,
    enabled:
      Boolean(showId) &&
      enabled &&
      queryClient.getQueryData(queryKeys.showEntries(showId)) === undefined,
    // A check-in made meanwhile is refused until it has uploaded (about a second), so ask again.
    retry: 5,
    retryDelay: 1000,
    gcTime: 0,
  });
  return useQuery<SecretaryEntry[]>({
    queryKey: queryKeys.showEntries(showId),
    queryFn: async () => {
      const { data, error } = await getEntriesForShow(showId);
      if (error) throw error;
      // The service normalizes both replication and PostgREST rows to the
      // SecretaryEntry contract; Supabase's nested relation inference cannot
      // express that normalized union at this boundary.
      return (data ?? []) as unknown as SecretaryEntry[];
    },
    enabled: Boolean(showId) && enabled,
    ...cacheStrategies.dynamic,
    ...(firstOpen.data && { placeholderData: firstOpen.data }),
    // The service reads the local replica first, so run it offline instead of
    // pausing (MYK9-955): an offline cold reload of the show home then has its
    // counts. A cold replica still needs the network and reports an error.
    networkMode: 'offlineFirst',
    ...(options.rereadOnMount && { refetchOnMount: 'always' as const }),
  });
};

// Get entries by dog ID
// Returns `{ rows, verified }` rather than a bare array: a dog's entries span
// many per-show replication scopes, so an offline result is only ever a lower
// bound. `verified` says whether the rows came from the authoritative online
// read, which is the only way a consumer can tell "this dog has nothing" from
// "we could not find out" (MYK9-121).
export const useEntriesByDogQuery = (dogId: string, enabled = true) => {
  return useQuery({
    queryKey: queryKeys.dogEntries(dogId),
    queryFn: async () => {
      const { data, error, verified, resultsVerified } = await getEntriesByDog(dogId);
      if (error) throw error;
      return { rows: data, verified, resultsVerified };
    },
    enabled: !!dogId && enabled,
    ...cacheStrategies.moderate,
  });
};

// Get entries by status
export const useEntriesByStatusQuery = (status: EntryStatus, enabled = true) => {
  return useQuery({
    queryKey: queryKeys.entriesByStatus(status),
    queryFn: async () => {
      const { data, error } = await getEntriesByStatus(status);
      if (error) throw error;
      return data;
    },
    enabled: !!status && enabled,
    ...cacheStrategies.moderate,
  });
};

// Search entries
export const useEntriesSearchQuery = (searchTerm: string, enabled = true) => {
  return useQuery({
    queryKey: queryKeys.entriesSearch(searchTerm),
    queryFn: async () => {
      const { data, error } = await searchEntries(searchTerm);
      if (error) throw error;
      return data;
    },
    enabled: !!searchTerm && searchTerm.length >= 2 && enabled,
    ...cacheStrategies.dynamic, // 1 minute stale for search results
  });
};
