import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { keepPreviousData, onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { replicatedDogRegistrationsTable, replicatedDogsTable } from '@/services/replication';
import { queryKeys } from '@/lib/queryClient';
import type { ReportDbEntry } from '@/lib/reports/types';
import { fetchReportHydration, type ReportHydrationReads } from './reportEntryHydration';
import { useHandlerPeopleRevision, useReplicaNotices } from './useReplicaNotices';

const subscribeOnline = (onChange: () => void) => onlineManager.subscribe(onChange);
const isOnline = () => onlineManager.isOnline();

/** The ids the three reads are keyed on: each entry with its handler, and each dog. */
function hydrationIds(entries: readonly ReportDbEntry[]): string {
  const refs = entries.map(entry => {
    const handlerId = (entry as { handler_id?: string | null }).handler_id ?? '';
    return `${entry.id ?? ''}:${handlerId}:${entry.dog_id ?? ''}`;
  });
  return refs.sort().join(',');
}

/** Any of the three reads came back incomplete (a failed batch, or the device copy offline). */
function isIncomplete(reads: ReportHydrationReads): boolean {
  return (
    reads.handlerRead?.readComplete === false ||
    reads.catalogRead?.readComplete === false ||
    reads.registrationsRead?.registrationsReadComplete === false
  );
}

/**
 * MYK9-3266: the people and dog reads (`fetchReportHydration`: handler junior profiles, catalog dog
 * profiles, dog registrations) for the printed-sheet rows, as their own query.
 *
 * Before, every replica notice (a score writes entries) re-ran all three for the whole show: 16 to
 * 20 requests per change per open Show Desk on a 500-entry show. A score does not change people or
 * dogs, so the reads are asked again only when their query key or a dog notice says so:
 *
 * - the key holds every entry id with its handler and dog, so a new entry, a new handler or a dog
 *   swap asks again;
 * - it holds the handler-people revision (people finished hydrating) and whether the device is
 *   online, so going offline reads the device copy and coming back reads the server;
 * - a dogs or dog-registrations notice invalidates it;
 * - an INCOMPLETE answer is asked again each time the rows are re-read, as before this change,
 *   so a failed batch recovers at the next score instead of staying unknown.
 *
 * React Query owns the answer's life: it is asked again on every mount (`refetchOnMount: 'always'`), so a change made
 * while Show Desk was closed is never served from an old answer, and an account change clears the
 * query cache (MYK9-429) like every other read. `rows` undefined disables it.
 */
export function usePrintedSheetHydration(
  showId: string,
  rows: ReportDbEntry[] | undefined,
  /** When the rows were last read (`dataUpdatedAt`): moves on every re-read, even an unchanged one. */
  rowsReadAt: number
) {
  const queryClient = useQueryClient();
  const online = useSyncExternalStore(subscribeOnline, isOnline, isOnline);
  const peopleRevision = useHandlerPeopleRevision();
  const ids = useMemo(() => (rows ? hydrationIds(rows) : ''), [rows]);
  const enabled = Boolean(showId) && rows !== undefined;

  // Built on first render, not at import, so mocks of the replication module stay partial.
  const dogSources = useMemo(
    () => (showId ? [replicatedDogsTable, replicatedDogRegistrationsTable] : []),
    [showId]
  );
  useReplicaNotices(enabled, dogSources, () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.printedSheetHydration(showId) });
  });

  const query = useQuery({
    queryKey: [...queryKeys.printedSheetHydration(showId), { online, peopleRevision, ids }],
    // The key pins exactly the ids these rows carry, so the reads are asked for these rows.
    queryFn: () => fetchReportHydration(rows ?? []),
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
    networkMode: 'always',
    // A new entry changes the key: keep showing the last answer (isFetching stays true, so no
    // print is confirmed against it) instead of dropping the rows while the new one is read.
    placeholderData: keepPreviousData,
  });

  const { data: reads, refetch, isFetching } = query;
  useEffect(() => {
    if (rows && reads && !isFetching && isIncomplete(reads)) void refetch();
    // Only a re-read of the rows retries; the answer arriving must not loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowsReadAt]);

  return query;
}
