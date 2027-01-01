/**
 * useAtShowClassList — React Query hook for the at-show ClassList page.
 *
 * Returns a show's trials + classes (as ringside `ClassEntry`s) plus the show's
 * organization (needed by `findPairedSectionedClass` to decide A/B pairing).
 */

import { formatShowDateRange } from '@/lib/format/dates';
import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  replicatedClassesTable,
  replicatedEntriesTable,
  replicatedShowsTable,
  replicatedTrialsTable,
} from '@/services/replication';
import { useDeviceFinishedGroups } from './useDeviceFinishedGroups';
import {
  areAtShowEntryCountsKnown,
  fetchAtShowClassList,
  isAtShowClassDataHydrated,
  refreshAtShowClassListEntries,
  type AtShowClassGroup,
} from './atShowClassListAdapter';
import { useShowDownloadRunning } from './useShowDownloadRunning';
import type { AtShowNextUpPreview } from './atShowNextUpPreview';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

export interface UseAtShowClassListResult {
  groups: AtShowClassGroup[];
  /** In-ring / next-up row previews across every trial, keyed by class id. */
  nextUpByClassId: Map<string, AtShowNextUpPreview>;
  /** Replicated entries across every trial, keyed by class id (merges combined A & B cards). */
  entriesByClassId: Map<string, ReplicatedEntry[]>;
  organization: string;
  showName: string;
  /** "Aug 1–3, 2030" from the replicated show, or null when it has no renderable date. */
  showDateLabel: string | null;
  /** Venue / location line from the replicated show, or null. */
  showLocation: string | null;
  /** Owning club, needed to match the show-desk route's club-scoped gate. */
  clubId: string | undefined;
  isLoading: boolean;
  /** True while the show-specific download this mount started runs, until the list and hydration proof are re-read (MYK9-2917). */
  showDownloadRunning: boolean;
  /** Try again: download this show again, then re-read (MYK9-2917). */
  retryShowDownload: () => void;
  error: Error | null;
  /**
   * False while this show's entry replica has never been read on this device.
   * Callers MUST render the per-class counters as unknown, not as zero
   * (MYK9-637).
   */
  entryCountsAvailable: boolean;
  /** Persisted proof for truthful offline zero-class copy. */
  classDataHydration: 'not-needed' | 'checking' | 'hydrated' | 'incomplete';
  /** Re-reads the local replica (counts included); resolves once the reads settle. */
  refresh: () => Promise<void>;
}

export function useAtShowClassList(showId: string | undefined): UseAtShowClassListResult {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!showId) return;
    const queryKey = ['at-show', 'classlist', showId] as const;
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey });
    };
    const invalidateStructure = () => {
      invalidate();
      void queryClient.invalidateQueries({
        queryKey: ['at-show', 'classlist-hydration', showId],
      });
    };
    const applyEntriesSnapshot = (
      allEntries: Parameters<typeof refreshAtShowClassListEntries>[1]
    ) => {
      let hadCachedGroups = false;
      queryClient.setQueryData<AtShowClassGroup[]>(queryKey, current => {
        if (!current) return undefined;
        hadCachedGroups = true;
        return refreshAtShowClassListEntries(current, allEntries, showId);
      });
      // A leading notification can race the initial query. In that one case,
      // preserve the old refetch behavior instead of dropping the update.
      if (!hadCachedGroups) invalidate();
      // The snapshot that lands from the show-scoped sync is also what makes
      // the counts knowable; re-ask, so a cold list stops reading as unknown
      // without waiting for a remount.
      void queryClient.invalidateQueries({
        queryKey: ['at-show', 'classlist-entry-counts', showId],
      });
    };
    const unsubscribe = [
      replicatedClassesTable.subscribe(invalidateStructure, { emitCurrent: false }),
      replicatedTrialsTable.subscribe(invalidateStructure, { emitCurrent: false }),
      replicatedEntriesTable.subscribe(applyEntriesSnapshot, { emitCurrent: false }),
    ];
    return () => unsubscribe.forEach(stop => stop());
  }, [queryClient, showId]);

  // MYK9-637: nothing else on this route hydrates the show's entries. The
  // app-wide ReplicationSyncProvider syncs `entries` with an EMPTY scope, which
  // the table treats as a no-op, so the class list read a permanently cold
  // store and rendered `0 / 0` for every class -- while the class DETAIL page
  // looked correct purely because ringside's EntryList calls
  // `forceSyncEntriesAndClasses` -> `syncAtShowData` on mount. Both surfaces
  // now hydrate through that one canonical call; it de-dupes in-flight work,
  // and the subscription above re-projects the counts when rows land.
  //
  // Deliberately fire-and-forget and defensively wrapped: this is offline-first
  // and a hydration failure must never break the local read.
  const { running: showDownloadRunning, rerun: retryShowDownload } = useShowDownloadRunning(
    showId,
    async () => {
      // Re-ask whether the counts are knowable the moment the sync settles,
      // NOT only when a replication notify arrives. A sync that writes zero
      // rows never notifies, so a genuinely empty show would otherwise sit on
      // the unknown dash for the page's whole lifetime. Fires on failure too.
      void queryClient.invalidateQueries({
        queryKey: ['at-show', 'classlist-entry-counts', showId],
      });
      // Hold the picker's first-download wait until the class list has been re-read from the
      // replica; the table notification can land after the download itself settles.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['at-show', 'classlist', showId] }),
        queryClient.invalidateQueries({ queryKey: ['at-show', 'classlist-hydration', showId] }),
      ]);
    }
  );

  const groupsQuery = useQuery({
    queryKey: ['at-show', 'classlist', showId],
    queryFn: () => fetchAtShowClassList(showId as string),
    enabled: !!showId,
    // Reads IndexedDB, so it must run without a network. The default "online"
    // mode PAUSES the queryFn offline, which leaves `isLoading` false and the
    // data undefined -- the page then renders "no classes" as a fact about the
    // show rather than about the connection. Matches RingsideShowBoundary and
    // the ringside EntryList, which already set this for the same reason.
    networkMode: 'always',
    // MYK9-1731: the replica subscriptions above only run while this list is mounted, so a class
    // added on Show Desk (the wizard writes the local replica) is missed. With the app's 5-minute
    // default staleTime, returning here served the cached list until a pull-to-refresh. The read
    // is local IndexedDB and cheap, so re-read it on every mount.
    staleTime: 0,
  });
  const showQuery = useQuery({
    queryKey: ['at-show', 'show', showId],
    queryFn: () => replicatedShowsTable.getShowById(showId as string),
    enabled: !!showId,
    networkMode: 'always',
    staleTime: 0,
  });

  // Keyed off the query data (not a `?? []` fallback) so the merged map keeps a
  // stable identity across renders where nothing refetched.
  const groupsData = groupsQuery.data;
  const storedGroups = useMemo(() => groupsData ?? [], [groupsData]);
  const groups = useDeviceFinishedGroups(showId, storedGroups);
  const shouldCheckClassHydration =
    !!showId && groupsData !== undefined && !groupsData.some(group => group.classes.length > 0);
  const classStructureKey = groupsData
    ?.map(group => `${group.trial.id}:${group.classes.length}`)
    .join('|');
  const classHydrationQuery = useQuery({
    // Counts belong in the key so an offline structural write cannot reuse a
    // hydration answer computed against the previous local snapshot.
    queryKey: ['at-show', 'classlist-hydration', showId, classStructureKey],
    queryFn: () => isAtShowClassDataHydrated(showId as string, groupsData ?? []),
    enabled: shouldCheckClassHydration,
    networkMode: 'always',
  });
  // Entry counts are a per-show fact, so this asks the entries replica once for
  // the show rather than per class. No sync happens here -- the queryFn must
  // stay read-only, because the entries subscription invalidates this key.
  const entryCountsQuery = useQuery({
    queryKey: ['at-show', 'classlist-entry-counts', showId],
    queryFn: () => areAtShowEntryCountsKnown(showId as string),
    enabled: !!showId,
    networkMode: 'always',
  });
  // A class that already reports entries proves the read succeeded, whatever
  // the metadata says. Since MYK9-645 `entry_count` is the EXPECTED count, not
  // row presence, so a show whose every entry is withdrawn or pulled falls
  // through to the `areAtShowEntryCountsKnown` metadata query above -- which is
  // the primary discriminator this fallback backs up, not the other way round.
  const hasAnyCountedEntries = groups.some(group =>
    group.classes.some(classEntry => classEntry.entry_count > 0)
  );

  const nextUpByClassId = useMemo(() => {
    const merged = new Map<string, AtShowNextUpPreview>();
    for (const group of groups) {
      for (const [classId, preview] of group.nextUpByClassId) merged.set(classId, preview);
    }
    return merged;
  }, [groups]);

  const entriesByClassId = useMemo(() => {
    const merged = new Map<string, ReplicatedEntry[]>();
    for (const group of groups) {
      for (const [classId, rows] of group.entriesByClassId ?? []) merged.set(classId, rows);
    }
    return merged;
  }, [groups]);

  return {
    groups,
    nextUpByClassId,
    entriesByClassId,
    organization: showQuery.data?.organization ?? '',
    showName: showQuery.data?.name ?? '',
    showDateLabel: formatShowDateRange(showQuery.data?.startDate, showQuery.data?.endDate) || null,
    showLocation: showQuery.data?.location || null,
    clubId: showQuery.data?.clubId ?? undefined,
    // Gate on BOTH queries: `organization` drives A/B pairing, so the page must
    // not group/render with the default ('') before the show metadata lands.
    entryCountsAvailable: hasAnyCountedEntries || entryCountsQuery.data === true,
    isLoading: groupsQuery.isLoading || showQuery.isLoading,
    showDownloadRunning,
    retryShowDownload,
    error: (groupsQuery.error as Error | null) ?? (showQuery.error as Error | null) ?? null,
    classDataHydration: !shouldCheckClassHydration
      ? 'not-needed'
      : classHydrationQuery.isLoading
        ? 'checking'
        : classHydrationQuery.data === true
          ? 'hydrated'
          : 'incomplete',
    // Retry every active source that can produce the current empty/error UI.
    // Hydration metadata has its own key and does not refetch merely because
    // the unchanged group structure was fetched again.
    refresh: async () => {
      await Promise.all([
        groupsQuery.refetch(),
        showQuery.refetch(),
        entryCountsQuery.refetch(),
        shouldCheckClassHydration ? classHydrationQuery.refetch() : undefined,
      ]);
    },
  };
}
