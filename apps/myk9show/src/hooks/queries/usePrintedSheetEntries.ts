import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { abortReason } from '@myk9/replication';
import { getTrialsByShow } from '@/services/database/trials';
import {
  replicatedArmbandsTable,
  replicatedClassesTable,
  replicatedDogRegistrationsTable,
  replicatedDogsTable,
  replicatedEntriesTable,
  replicatedTrialsTable,
} from '@/services/replication';
import { cacheStrategies, queryKeys } from '@/lib/queryClient';
import type { ReportDbEntry } from '@/lib/reports/types';
import type { DbClass, DbTrial } from '@/types/database-mappings';
import { getEntriesByShowFromReplication } from '@/services/database/entries';
import { waitForFirstShowSync } from '@/services/database/entries/waitForFirstShowSync';
import { applyReportHydration } from './reportEntryHydration';
import { usePrintedSheetHydration } from './usePrintedSheetHydration';
import { useHandlerPeopleRevisionChange, useReplicaNotices } from './useReplicaNotices';
import { getHandlerPeopleHydrationRevision } from '@/services/database/entries/handlerHydration';
import { useShowClassRows } from './useShowClassRows';

/** A burst of notices (one score writes several tables) becomes one refetch. */
const NOTICE_DEBOUNCE_MS = 500;

const READ_OPTIONS = { ...cacheStrategies.moderate, networkMode: 'always' } as const;

export interface PrintedSheetData {
  entries: ReportDbEntry[];
  trials: DbTrial[];
  classes: DbClass[];
  /** False when the registrations read did not complete; the numbers are then unknown, not empty. */
  registrationsReadComplete: boolean;
}

/**
 * The show's entries, trials and classes as the printed sheets (check-in sheet, scoresheet) read
 * them, so the class card's "changed since printing" fingerprint and the PDF are built from one
 * set of rows (MYK9-2103).
 *
 * The rows are Reports' own show read (the replica read `readReportEntries` makes after a
 * notice) and they are hydrated by the same two halves `hydrateReportEntries` runs
 * (`fetchReportHydration`, `applyReportHydration`), re-read on the same notices (entries, dogs,
 * trials, classes, armbands) as `useReportData`. MYK9-3266: the network half is its own query
 * (`usePrintedSheetHydration`), asked again only when people or dogs change or new entries
 * appear, not on every score. The only difference is a debounce on replica notices, so a burst (one score
 * writes several tables) while Show Desk is open becomes one re-read. Parity holds by
 * construction, not by cache keys. The read never runs the network refresh (Show Desk's own sync
 * keeps the replica current), and `networkMode: 'always'` lets a cold offline load read the
 * device copy.
 */
export function usePrintedSheetEntries(showId: string) {
  const queryClient = useQueryClient();
  // Stable array, built on first render (not at import) so a test that mocks the replication
  // module without these tables fails only if it renders this hook.
  const noticeSources = useMemo(
    () => [
      replicatedTrialsTable,
      replicatedClassesTable,
      replicatedEntriesTable,
      replicatedDogsTable,
      replicatedDogRegistrationsTable,
      replicatedArmbandsTable,
    ],
    []
  );
  const enabled = Boolean(showId);
  const entriesKey = queryKeys.printedSheetEntries(showId);
  // A replica notice waiting out its debounce: the rows below are about to be re-read.
  const [noticePending, setNoticePending] = useState(false);

  useReplicaNotices(
    enabled,
    noticeSources,
    () => {
      for (const queryKey of [
        queryKeys.showTrials(showId),
        queryKeys.showClasses(showId),
        entriesKey,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
    NOTICE_DEBOUNCE_MS,
    setNoticePending
  );

  useHandlerPeopleRevisionChange(() => {
    if (enabled) void queryClient.invalidateQueries({ queryKey: entriesKey });
  });

  // The rows: Reports' own show read (`readReportEntries` with scope 'all' after a replica
  // notice), re-read on every notice, and replayed like it while handler people finish
  // hydrating mid-read (the rows carry the handler identity). Their people and dog details are a
  // separate query (MYK9-3266) that a score does not re-ask.
  const entriesQuery = useQuery({
    queryKey: entriesKey,
    queryFn: async ({ signal }) => {
      // MYK9-3643: a read during the show's first sync would download the whole show itself.
      await waitForFirstShowSync(showId);
      // A later notice replaced this read while it waited; only the newest one reads.
      // Not `throwIfAborted`: Safari 14.1 to 15.3, which the build targets, lacks it.
      if (signal.aborted) throw abortReason(signal);
      const readRows = async () => {
        const { data, error } = await getEntriesByShowFromReplication(showId);
        if (error) throw error;
        return (data ?? []) as ReportDbEntry[];
      };
      let revision = getHandlerPeopleHydrationRevision();
      let rows = await readRows();
      while (getHandlerPeopleHydrationRevision() > revision) {
        revision = getHandlerPeopleHydrationRevision();
        rows = await readRows();
      }
      return rows;
    },
    enabled,
    ...READ_OPTIONS,
  });
  const hydrationQuery = usePrintedSheetHydration(
    showId,
    entriesQuery.data,
    entriesQuery.dataUpdatedAt
  );

  const trialsQuery = useQuery({
    queryKey: queryKeys.showTrials(showId),
    queryFn: async () => {
      const { data, error } = await getTrialsByShow(showId);
      if (error) throw error;
      return data ?? [];
    },
    enabled,
    ...READ_OPTIONS,
  });
  const trialIds = useMemo(
    () => ((trialsQuery.data ?? []) as Array<{ id: string }>).map(trial => trial.id),
    [trialsQuery.data]
  );
  const classesQuery = useShowClassRows({
    showId,
    trialId: 'all',
    trialIds,
    enabled: trialsQuery.isSuccess,
  });

  const rows = entriesQuery.data;
  const reads = hydrationQuery.data;
  const data = useMemo<PrintedSheetData | undefined>(() => {
    if (!rows || !reads || !trialsQuery.data || !classesQuery.data) return undefined;
    const read = applyReportHydration(rows, reads);
    return {
      entries: read.entries,
      trials: trialsQuery.data as unknown as DbTrial[],
      classes: classesQuery.data as unknown as DbClass[],
      registrationsReadComplete: read.registrationsReadComplete,
    };
  }, [classesQuery.data, reads, rows, trialsQuery.data]);

  return {
    data,
    isError:
      entriesQuery.isError || hydrationQuery.isError || trialsQuery.isError || classesQuery.isError,
    /** Any of the reads is in flight (a placeholder hydration answer counts as in flight). */
    isFetching:
      entriesQuery.isFetching ||
      hydrationQuery.isFetching ||
      trialsQuery.isFetching ||
      classesQuery.isFetching,
    /**
     * A replica notice has arrived and its re-read has not started. A print must not be confirmed
     * against these rows in that window (MYK9-2103).
     */
    noticePending,
  };
}
