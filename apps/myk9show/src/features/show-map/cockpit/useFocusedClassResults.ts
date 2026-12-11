import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import type { ReleaseOutcome } from '@/features/results-tab/releaseClassRow';
import { useClassResultsControl } from '@/features/results-tab/useClassResultsControl';
import { useFocusedClassResultsData } from './FocusedClassResultsData';

const NOT_READY: ReleaseOutcome = { kind: 'skipped', reason: null };

/**
 * One finished class's results on Show Desk (MYK9-2693): its row and its post, hide and check
 * controls, bound to that class. The row comes from the Results tab's own read
 * (`useResultsTabData`): its schedule, entries and paperwork reads are the cached ones Show Desk
 * already holds, and it carries the re-read on mount and on every replica notice, so an offline Fix
 * reaches these scores without a reload. The controls are the Results tab's
 * (`useClassResultsControl`), so there is still one release path (MYK9-1318).
 *
 * Every control acts on the class it was built for, never on a row the caller passes, so a second
 * surface cannot post one class with another's gates.
 */
export function useFocusedClassResults(showId: string, classId: string) {
  const data = useFocusedClassResultsData();
  const row: ResultsClassRow | null =
    data.readState === 'ready'
      ? (data.rows.find(candidate => candidate.id === classId) ?? null)
      : null;
  const control = useClassResultsControl(showId, row?.id ?? null);
  return {
    row,
    readState: data.readState,
    /** Ready, but the last refresh failed: what is shown may be out of date. */
    refreshFailed: data.refreshFailed,
    retry: data.retry,
    /** Whether the coin flip groups ties by points: the server's key (the stored flag). */
    isNationals: data.ranksByPoints,
    rankingKeyState: data.rankingKeyState,
    trials: data.trials,
    control,
    post: (): Promise<ReleaseOutcome> =>
      row ? control.handleRelease(row) : Promise.resolve(NOT_READY),
    hide: () => {
      if (row) control.handleHide(row);
    },
    undoCheck: () => {
      if (row) control.undoVerify(row);
    },
  };
}
