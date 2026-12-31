import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEntriesPersonId } from '@/hooks/useEntriesPersonId';
import { getUserEntries } from '@/services/database/entries';
import { replicatedClassesTable, replicatedEntriesTable } from '@/services/replication';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable.mapper';
import type { ReplicatedClass } from '@/services/replication/replicatedClassRow';
import { NO_OWN_RESULTS, type OwnShowResult } from './myAtShowEntryDetails.helpers';
import { ownClassesSignature, ownEntriesSignature } from './myShowResultSignals';

type OwnResultsData = {
  results: ReadonlyMap<string, OwnShowResult>;
  serverConfirmed: boolean;
  classIds: ReadonlySet<string>;
  ranClassIds: ReadonlySet<string>;
};

type OwnRow = {
  id?: string;
  show_id?: string | null;
  class_id?: string | null;
  is_scored?: boolean | null;
  result_status?: string | null;
  search_time_seconds?: number | null;
  total_faults?: number | null;
  final_placement?: number | null;
  class_results_released_at?: string | null;
  class?: { scored_count?: number | null; judge_signed_off_at?: string | null } | null;
  handler_id?: string | null;
  dog?: { owner_id?: string | null; co_owner_id?: string | null } | null;
};

/**
 * The exhibitor's own results for one show, keyed by entry id, from the same
 * masked read My Entries uses (MYK9-1026). `getUserEntries` prefers the
 * cascade-aware results view and its offline fallback nulls every scored
 * column, so a preset- or privacy-withheld result never reaches the row, even
 * when a staff session on this device left unmasked scores in the show replica.
 */
export function useMyShowResults(showId: string | undefined): ReadonlyMap<string, OwnShowResult> {
  return useMyShowResultsRead(showId).results;
}

/** The same read, plus whether the server answered it: an empty map alone cannot say which. */
export function useMyShowResultsRead(showId: string | undefined): {
  results: ReadonlyMap<string, OwnShowResult>;
  isLoading: boolean;
  isConfirmed: boolean;
} {
  const personId = useEntriesPersonId();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['at-show', 'my-results', personId, showId], [personId, showId]);

  // Re-read when a judge's score lands (entries) or a secretary releases or unreleases a class
  // (classes), so the row follows both. Only for a change to this person's own rows: every
  // emission carries the whole table, and most are other people's dogs (MYK9-3861).
  useEffect(() => {
    if (!showId || !personId) return;
    const refresh = () => void queryClient.invalidateQueries({ queryKey });
    // An answer already cached was read before this mount; the replica may have moved since.
    const wasCached = queryClient.getQueryData(queryKey) !== undefined;
    let entries: ReplicatedEntry[] | null = null;
    let classes: ReplicatedClass[] | null = null;
    // No server answer to hold on to (the read failed, or fell back to the replica): any signal
    // is worth another try.
    const unanswered = () => {
      const state = queryClient.getQueryState<OwnResultsData>(queryKey);
      return state?.status === 'error' || state?.data?.serverConfirmed === false;
    };

    const onRows = (changed: (scope: Parameters<typeof ownEntriesSignature>[1]) => boolean) => {
      const data = queryClient.getQueryData<OwnResultsData>(queryKey);
      if (unanswered()) return refresh();
      const scope = {
        showId,
        personId,
        entryIds: new Set(data?.results.keys()),
        classIds: data?.classIds ?? new Set<string>(),
        ranClassIds: data?.ranClassIds ?? new Set<string>(),
      };
      if (changed(scope)) refresh();
    };

    const unsubscribeEntries = replicatedEntriesTable.subscribe(next => {
      const previous = entries;
      entries = next;
      if (previous === null) {
        if (wasCached || unanswered()) refresh();
        return;
      }
      onRows(scope => ownEntriesSignature(previous, scope) !== ownEntriesSignature(next, scope));
    });
    const unsubscribeClasses = replicatedClassesTable.subscribe(next => {
      const previous = classes;
      classes = next;
      if (previous === null) return;
      onRows(
        scope =>
          ownClassesSignature(previous, entries ?? [], scope) !==
          ownClassesSignature(next, entries ?? [], scope)
      );
    });
    return () => {
      unsubscribeEntries();
      unsubscribeClasses();
    };
  }, [queryClient, queryKey, showId, personId]);

  const { data, isPending, isError } = useQuery({
    queryKey,
    queryFn: async (): Promise<OwnResultsData> => {
      const { data: rows, error, source } = await getUserEntries(personId as string);
      if (error) throw error;
      const serverConfirmed =
        source === 'confirmed' || source === 'confirmed-move-up-link-unavailable';
      const results = new Map<string, OwnShowResult>();
      const classIds = new Set<string>();
      const ranClassIds = new Set<string>();
      for (const row of (rows ?? []) as OwnRow[]) {
        if (!row.id || row.show_id !== showId) continue;
        if (row.class_id) classIds.add(row.class_id);
        if (row.class_id && row.is_scored === true) ranClassIds.add(row.class_id);
        results.set(row.id, {
          isScored: row.is_scored === true,
          resultStatus: row.result_status ?? null,
          searchTimeSeconds: row.search_time_seconds ?? null,
          totalFaults: row.total_faults ?? null,
          finalPlacement: row.final_placement ?? null,
          resultsReleasedAt: row.class_results_released_at ?? null,
          judgeSignedOffAt: row.class?.judge_signed_off_at ?? null,
          classScoredCount: row.class?.scored_count ?? null,
          serverConfirmed,
          handlerId: row.handler_id,
          dogOwnerId: row.dog?.owner_id,
          dogCoOwnerId: row.dog?.co_owner_id,
        });
      }
      return { results, serverConfirmed, classIds, ranClassIds };
    },
    enabled: !!personId && !!showId,
    retry: 1,
    // `networkMode: 'always'` turns this off, which would leave an offline fallback standing.
    refetchOnReconnect: true,
    // Account-scoped rows: never let a previous account's results answer.
    placeholderData: () => undefined,
    // `getUserEntries` has its own offline fallback; the default 'online' mode
    // would park this query offline and never reach it.
    networkMode: 'always' as const,
  });

  return {
    results: data?.results ?? NO_OWN_RESULTS,
    isLoading: isPending,
    isConfirmed: !isError && data?.serverConfirmed === true,
  };
}
