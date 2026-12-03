import { useMemo } from 'react';
import { useEntryStore } from '@/store/entryStore';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useAuthContext } from '@/hooks/useAuthContext';
import { getDogDisplayName } from '@/types/dog-types';
import { compareStoredRunOrderNullLast, ownEntryQueueState } from '@/utils/showEntryRunQueue';
import type { RunQueueState } from '@myk9/ringside/run-queue';
import { dbSecondsToInputFormat } from '@/utils/scoringMappings';
import { selectOwnedDogIds } from '@/utils/dogOwnership';
import { isResultFinal } from '@myk9/core';
import { deriveResultReleaseDisplay } from '@/features/result-card/resultReleaseDisplay';
import type { RawEntryRow } from '@/hooks/queries/useClassEntriesRaw';

export interface MyClassEntry {
  entryId: string;
  dogId: string;
  dogName: string;
  armband: string;
  /** Sort key only (MYK9-992): never render it, show `queue` instead. */
  runOrder: number;
  /** The dog's own state; never a counted place (see ownEntryQueueState). */
  queue: RunQueueState | null;
  hasResult: boolean;
  result?: {
    qualified: boolean;
    time?: string;
    placement?: number;
    faults?: number;
    /** MYK9-2094, MYK9-2709: true until posted and initialled; the row labels it "preliminary". */
    isPreliminary: boolean;
  };
}

export interface UseMyEntriesInClassResult {
  myEntries: MyClassEntry[];
  isAfterClass: boolean;
}

export function useMyEntriesInClass(
  classId: string | undefined,
  /**
   * Released results read directly from `view_public_entry_results` (see
   * `useClassReleasedResults`). When provided, scoring/result values are
   * sourced from these rows instead of the replication store, which is cold
   * or stale for a post-show exhibitor/guest. Run-order/position (pre-class
   * info) still come from the replication store.
   */
  releasedRows?: RawEntryRow[],
  /** The class row this device holds says it is judged on paper (MYK9-1970). */
  scoresOnPaper = false,
  /** The class's `results_released_at`; unset means the store's results are unreleased. */
  resultsReleasedAt?: string | null,
  /** The class's `judge_signed_off_at`: a posted result reads preliminary until it is set (MYK9-2709). */
  judgeSignedOffAt?: string | null
): UseMyEntriesInClassResult {
  const { userWithRoles } = useAuthContext();
  const allEntries = useEntryStore(s => s.entries);
  const { dogs } = useDogStoreCompat();

  const databaseUserId = userWithRoles?.databaseUserId;

  return useMemo(() => {
    if (!classId || !databaseUserId) return { myEntries: [], isAfterClass: false };

    // A cached read outlives "Hide results": only a class posted now shows its rows (MYK9-2709).
    const postedRows = resultsReleasedAt ? (releasedRows ?? []) : [];
    const releasedById = new Map(postedRows.map(r => [r.id, r]));

    const myDogIds = selectOwnedDogIds(dogs, databaseUserId);
    if (myDogIds.size === 0) return { myEntries: [], isAfterClass: false };

    const dogNameMap = new Map(
      dogs.filter(d => myDogIds.has(d.id)).map(d => [d.id, getDogDisplayName(d) || 'Unknown Dog'])
    );

    const classEntries = allEntries.filter(e => e.classId === classId);

    // Build the result shape from a directly-read released row.
    const releasedResult = (r: RawEntryRow): NonNullable<MyClassEntry['result']> => {
      const time = dbSecondsToInputFormat(r.search_time_seconds);
      return {
        qualified: r.result_status === 'qualified',
        // Posted (checked above); still preliminary until the judge initials.
        isPreliminary: !isResultFinal(resultsReleasedAt, judgeSignedOffAt),
        ...(time ? { time } : {}),
        ...(r.final_placement != null ? { placement: r.final_placement } : {}),
        ...(r.total_faults != null ? { faults: r.total_faults } : {}),
      };
    };

    const myEntries: MyClassEntry[] = [];
    const seenEntryIds = new Set<string>();

    for (const entry of classEntries) {
      if (!myDogIds.has(entry.dogId)) continue;
      seenEntryIds.add(entry.id);

      const runOrder = entry.registrationData.runOrder ?? 0;
      const queue = ownEntryQueueState(entry, scoresOnPaper);
      // Shared run queue (see utils/showEntryRunQueue): the in-ring dog is
      // excluded from the waiting queue, so the place matches the entry-list
      // pill and the push notification.

      // Prefer released results (direct read) over the replication store: the
      // store is stale for a post-show exhibitor whose entries were scored
      // at-show after their last sync.
      const released = releasedById.get(entry.id);
      const compData = entry.competitionData;

      if (released?.is_scored) {
        myEntries.push({
          entryId: entry.id,
          dogId: entry.dogId,
          dogName: dogNameMap.get(entry.dogId) ?? 'Unknown Dog',
          armband: entry.registrationData.armband ?? released.armband ?? '',
          runOrder,
          queue: { kind: 'done' },
          hasResult: true,
          result: releasedResult(released),
        });
        continue;
      }

      // MYK9-2715: the store may hold unmasked rows from a staff session; until the class is
      // posted the exhibitor sees the dog's queue state and nothing built from them.
      const hasResult = !!compData && !!resultsReleasedAt;
      const release = deriveResultReleaseDisplay({
        resultsReleasedAt,
        judgeSignedOffAt,
        resultStatus: compData?.qualified ? 'qualified' : null,
        finalPlacement: compData?.placement ? parseInt(compData.placement, 10) : null,
      });

      myEntries.push({
        entryId: entry.id,
        dogId: entry.dogId,
        dogName: dogNameMap.get(entry.dogId) ?? 'Unknown Dog',
        armband: entry.registrationData.armband ?? '',
        runOrder,
        queue,
        hasResult,
        ...(hasResult && compData
          ? {
              result: {
                qualified: compData.qualified ?? false,
                isPreliminary: release.isPreliminary,
                ...(compData.time != null ? { time: compData.time } : {}),
                // MYK9-263: an unreleased class withholds the placement.
                ...(release.placement != null ? { placement: release.placement } : {}),
                ...(compData.faults != null ? { faults: compData.faults } : {}),
              },
            }
          : {}),
      });
    }

    // Cold-store fallback: when the replication store has no entries for this
    // class (post-show exhibitor / guest who never synced this show), synthesize
    // "my entries" directly from the released rows by matching dog ownership.
    // Run-order/position are irrelevant post-release, so they default to 0.
    for (const released of postedRows) {
      if (!released.is_scored) continue;
      if (seenEntryIds.has(released.id)) continue;
      if (!released.dog_id || !myDogIds.has(released.dog_id)) continue;
      seenEntryIds.add(released.id);

      myEntries.push({
        entryId: released.id,
        dogId: released.dog_id,
        dogName:
          dogNameMap.get(released.dog_id) ??
          released.dog?.call_name ??
          released.dog?.name ??
          'Unknown Dog',
        armband: released.armband ?? '',
        runOrder: 0,
        queue: { kind: 'done' },
        hasResult: true,
        result: releasedResult(released),
      });
    }

    // 0 means "no run order yet": those dogs go last.
    myEntries.sort((a, b) => compareStoredRunOrderNullLast(a.runOrder || null, b.runOrder || null));

    const isAfterClass = myEntries.some(e => e.hasResult);

    return { myEntries, isAfterClass };
  }, [
    classId,
    databaseUserId,
    allEntries,
    dogs,
    releasedRows,
    scoresOnPaper,
    resultsReleasedAt,
    judgeSignedOffAt,
  ]);
}
