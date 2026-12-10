import { useEffect, useState } from 'react';
import { syncAtShowData } from './atShowDataAdapter';

/**
 * Shows whose first show-specific download (`syncAtShowData`) settled, and whose class list was
 * re-read afterwards, on this device session. Module scope on purpose: a remount during a routine
 * poll must not bring the skeleton back (docs/INTENT.md: later syncs stay in the background).
 */
const settledShowIds = new Set<string>();

/** Test seam: forget which shows have settled. */
export function resetShowDownloadSettled(): void {
  settledShowIds.clear();
}

/**
 * MYK9-2917: fires the show-specific download and reports whether the FIRST one for this show is
 * still running. A just-set-up show has no local classes until it lands, so the picker must not
 * claim "no classes yet" before then. Settling includes failure (the picker's own sync-error and
 * offline guards own those cases). `onSettled` runs after every run and is awaited before the
 * show counts as settled, so the picker's own class-list re-read has finished first and the empty
 * state is never read off the stale pre-download result.
 */
export function useShowDownloadPending(
  showId: string | undefined,
  onSettled: () => void | Promise<unknown>
): boolean {
  const [, setSettledTick] = useState(0);

  useEffect(() => {
    if (!showId) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => syncAtShowData(showId))
      .catch(() => {})
      .then(() => onSettled())
      .catch(() => {})
      .finally(() => {
        settledShowIds.add(showId);
        if (!cancelled) setSettledTick(tick => tick + 1);
      });
    return () => {
      cancelled = true;
    };
    // onSettled is a stable closure over queryClient/showId at the call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId]);

  return !!showId && !settledShowIds.has(showId);
}
