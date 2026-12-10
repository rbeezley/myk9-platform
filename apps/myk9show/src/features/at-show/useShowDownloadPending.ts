import { useEffect, useState } from 'react';
import { syncAtShowData } from './atShowDataAdapter';

/**
 * Shows whose first show-specific download (`syncAtShowData`) settled on this device session.
 * Module scope on purpose: a remount during a routine poll must not bring the skeleton back
 * (docs/INTENT.md: later syncs stay in the background).
 */
const settledShowIds = new Set<string>();

/**
 * Venue wifi can associate without carrying traffic, so a download may never settle. Past this
 * wait the picker stops holding the skeleton and falls through to its own sync-error / empty states.
 */
export const SHOW_DOWNLOAD_PENDING_MAX_MS = 15_000;

/** Test seam: forget which shows have settled. */
export function resetShowDownloadSettled(): void {
  settledShowIds.clear();
}

/**
 * MYK9-2917: fires the show-specific download and reports whether the FIRST one for this show is
 * still running. A just-set-up show has no local classes until it lands, so the picker must not
 * claim "no classes yet" before then. Settling includes failure (the answer is then unknown, which
 * the picker's own sync-error and offline guards already cover). `onSettled` runs after every run.
 */
export function useShowDownloadPending(showId: string | undefined, onSettled: () => void): boolean {
  const [, setSettledTick] = useState(0);
  const [timedOutShowId, setTimedOutShowId] = useState<string | undefined>();

  useEffect(() => {
    if (!showId) return;
    let cancelled = false;
    const giveUp = window.setTimeout(() => setTimedOutShowId(showId), SHOW_DOWNLOAD_PENDING_MAX_MS);
    void Promise.resolve()
      .then(() => syncAtShowData(showId))
      .catch(() => {})
      .finally(() => {
        window.clearTimeout(giveUp);
        settledShowIds.add(showId);
        if (!cancelled) setSettledTick(tick => tick + 1);
        onSettled();
      });
    return () => {
      cancelled = true;
      window.clearTimeout(giveUp);
    };
    // onSettled is a stable closure over queryClient/showId at the call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId]);

  return !!showId && !settledShowIds.has(showId) && timedOutShowId !== showId;
}
