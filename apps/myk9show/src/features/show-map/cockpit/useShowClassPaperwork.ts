/**
 * Per-class paperwork state (check-in sheet, score sheets, results sheet, armband and ribbon
 * labels) assembled from the SAME class rows Reports fingerprints and the replicated print
 * confirmations (MYK9-1031).
 *
 * A print is "current" only when the descriptor built here equals the one the confirmation stored,
 * so every surface that answers "is this printed?" must build it from the same class rows.
 * Overview (`ShowDeskPanel`) uses this hook; Reports reads its class rows through the same
 * `useShowClassRows` hook (one query key), and both gate on `resolveReportReadiness`.
 *
 * `available` is false until BOTH sub-reads can be trusted: without the class rows or the confirmations,
 * "not printed" is not a finding. React Query keeps `data` after a failed or in-flight refetch, so
 * the class read must be `ready` (settled, not erroring, not refetching), never merely have data.
 *
 * The check-in sheet and scoresheet are fingerprinted from `usePrintedSheetEntries` (the PDF's own
 * rows and class source), not from the class rows above or `entries` (MYK9-2103): until that read
 * has data those rows read unknown, and while it is re-reading (or a replica notice is waiting)
 * the verdict still shows but no print is confirmed.
 *
 * A status that reads unknown never hides an action: while the class rows are loading or failed,
 * rows still render from the tree classes (print link only, state unknown, no confirmation, because
 * those rows lack the facts a fingerprint includes and would record a print against obsolete facts).
 */
import { useMemo } from 'react';

import type { ReadStatus } from '@/features/_shared/combineReads';
import { readinessOf, resolveReportReadiness } from '@/hooks/queries/reportReadiness';
import { useOnlineStatus } from '@/lib/networkUtils';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { useShowClassRows } from '@/hooks/queries/useShowClassRows';
import { usePrintedSheetEntries } from '@/hooks/queries/usePrintedSheetEntries';
import type { DbClass, DbEntry } from '@/types/database-mappings';
import { classifyAttentionRead, combineAttentionReads } from '../attentionReadState';
import { buildClassPaperworkMap } from './buildClassPaperworkMap';
import { linkPaperworkMap } from './paperworkReturnTo';
import type { SecretaryCockpitPaperwork } from './secretaryCockpitTypes';
import { useShowPaperworkPrints } from './useShowPaperworkPrints';

export function useShowClassPaperwork(input: {
  showId: string;
  /** `registryId` picks the registration number a printed sheet shows (MYK9-2103). */
  trials: readonly { id: string; trialDate: string; registryId?: string | null | undefined }[];
  /** Tree class rows (camelCase): the print-link-only fallback while the full rows are unavailable. */
  classes?: readonly { id: string; trialId?: string | null }[];
  entries: readonly unknown[];
  returnTo: string;
}) {
  const { showId, trials, classes = [], entries, returnTo } = input;
  const prints = useShowPaperworkPrints(showId);
  // The judge the sheet prints falls back to the show's assignments, so the fingerprint does too.
  // Undefined while the show details are unavailable (a cold offline open): the fingerprint then
  // hashes the unresolved judge and corrects itself once they load (MYK9-2116).
  const assignedJudges = useFastShowDetails(showId).show?.assignedJudges;
  // The rows the check-in sheet and scoresheet print from, read the way Reports reads them
  // (MYK9-2103); their fingerprints hash exactly this, never the `SecretaryEntry` rows.
  const printedSheetEntries = usePrintedSheetEntries(showId);
  const printedData = printedSheetEntries.data;
  const printedSheets = useMemo(
    () =>
      printedData
        ? {
            trials: printedData.trials,
            classes: printedData.classes,
            entries: printedData.entries,
          }
        : undefined,
    [printedData]
  );
  // A verdict may show from rows being replaced, but no print is confirmed against them: a
  // stamped fingerprint of rows about to change would read "changed" on the next render.
  const printedSheetsSettled =
    printedData !== undefined &&
    !printedSheetEntries.isError &&
    !printedSheetEntries.isFetching &&
    // A judge known only through the show's assignments prints "Judge unassigned" until the show
    // details load; stamping that would record a sheet nobody prints.
    assignedJudges !== undefined &&
    !printedSheetEntries.noticePending;
  // Online, an incomplete registrations read means the server read failed or was partial. Offline
  // it is the device copy, which is also what prints, so confirming from it matches the paper.
  const isOnline = useOnlineStatus();
  const registrationsUnknown = isOnline && printedData?.registrationsReadComplete === false;
  const trialIds = useMemo(() => trials.map(trial => trial.id), [trials]);

  // The same cached read Reports fingerprints (one key, one subscription, refetch on mount).
  const classFacts = useShowClassRows({
    showId,
    trialId: 'all',
    trialIds,
    enabled: trialIds.length > 0,
  });

  // Only a settled read counts: `data` survives a failed or in-flight refetch, and cached rows
  // that are being replaced describe obsolete facts, so a confirmation recorded now would stamp
  // a fingerprint nobody can match. `ready` is Reports' rule for the same question.
  const classesAvailable = resolveReportReadiness([readinessOf(classFacts)]) === 'ready';
  const available =
    classesAvailable && prints.data !== undefined && !prints.isError && !prints.syncFailed;

  // Built without the page's address (MYK9-2751): picking a class or changing a filter only
  // re-links the print hrefs below, so neither the fingerprints nor anything projected from this
  // map is rebuilt for a navigation.
  const unlinkedByClassId = useMemo<
    ReadonlyMap<string, readonly SecretaryCockpitPaperwork[]>
  >(() => {
    return buildClassPaperworkMap({
      showId,
      classes: (classesAvailable
        ? (classFacts.data ?? [])
        : classes.map(classItem => ({
            ...classItem,
            trial_id: classItem.trialId,
          }))) as unknown as DbClass[],
      trials,
      entries: entries as unknown as DbEntry[],
      records: classesAvailable ? (prints.data ?? []) : [],
      recordsUnavailable: !available,
      withholdConfirmation: !classesAvailable,
      printedSheets,
      printedSheetsSettled,
      registrationsUnknown,
      returnTo: '',
      assignedJudges,
    });
  }, [
    assignedJudges,
    available,
    classFacts.data,
    classes,
    classesAvailable,
    entries,
    prints.data,
    printedSheets,
    printedSheetsSettled,
    registrationsUnknown,
    showId,
    trials,
  ]);
  const byClassId = useMemo(
    () => linkPaperworkMap(unlinkedByClassId, returnTo),
    [returnTo, unlinkedByClassId]
  );

  // Reported for `combineReads` so a caller can say which part is unavailable (MYK9-1031).
  const reads: ReadStatus[] = [
    {
      key: 'class-rows',
      critical: false,
      hasData: classFacts.data !== undefined,
      isLoading: classFacts.isLoading,
      isError: classFacts.isError,
    },
    {
      key: 'print-history',
      critical: false,
      hasData: prints.data !== undefined && !prints.syncFailed,
      isLoading: prints.isLoading,
      isError: prints.isError || prints.syncFailed,
    },
  ];

  // MYK9-3254: the count's one settlement rule. Cached class rows being re-read (a revisit refetches
  // on mount) are unavailable until settled, so that refresh is pending, not "unknown".
  // A read that failed its last refresh and holds rows is not usable here either: `available` is
  // false for it, so its verdicts read unknown and the count must be a floor, never exact.
  const { pending: loading, failed } = combineAttentionReads([
    classifyAttentionRead({
      hasData: classFacts.data !== undefined,
      isFetching: classFacts.isFetching,
      isError: classFacts.isError,
      dataUsable: classesAvailable,
      enabled: trialIds.length > 0,
    }),
    classifyAttentionRead({
      hasData: prints.data !== undefined,
      // Local rows read before the first server sync settles may be an empty history.
      isFetching: prints.isFetching || prints.syncPending,
      isError: prints.isError || prints.syncFailed,
      dataUsable: !prints.isError && !prints.syncFailed && !prints.syncPending,
    }),
    classifyAttentionRead({
      hasData: printedData !== undefined,
      isFetching: printedSheetEntries.isFetching,
      isError: printedSheetEntries.isError,
      dataUsable: !printedSheetEntries.isError,
    }),
  ]);

  return {
    loading,
    /** A paperwork read failed with no usable answer: the attention count is a floor (MYK9-3254). */
    failed,
    byClassId,
    /**
     * The same paperwork with print links that carry no `returnTo`: stable across navigation, for
     * a caller that projects from it and links its own output (MYK9-2751, `linkPaperwork`).
     */
    unlinkedByClassId,
    printedSheetEntries,
    available,
    /**
     * Any print record exists for the show, read raw: the per-class map leaves out emergency
     * packets and rows for classes without entries, so it cannot answer "was this ever used"
     * (MYK9-1620).
     */
    hasPrintRecords: (prints.data?.length ?? 0) > 0,
    /**
     * The full class rows (carry `results_released_at` and, MYK9-1031, the paper check);
     * undefined until read.
     */
    classRows: classFacts.data as
      | readonly {
          id: string;
          results_released_at?: string | null;
          results_verified_at?: string | null;
          results_verified_by?: string | null;
          status_source?: string | null;
        }[]
      | undefined,
    reads,
    /** Refetches the class rows and re-syncs the print confirmations. */
    refetch: () => {
      void classFacts.refetch();
      prints.resync?.();
      void prints.refetch();
    },
  };
}
