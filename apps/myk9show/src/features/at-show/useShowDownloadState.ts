import { useCallback, useEffect, useState } from 'react';
import { syncAtShowData } from './atShowDataAdapter';

export type ShowDownloadState = 'pending' | 'ok' | 'unconfirmed';

/**
 * Per-show result of the first show-specific download (`syncAtShowData`) on this device session.
 * Module scope on purpose: a remount during a routine poll must not bring the skeleton back
 * (docs/INTENT.md: later syncs stay in the background), and a stalled show must not restart its wait.
 * `unconfirmed` = the download failed, was aborted, or outlived the wait: we cannot say what the show holds.
 */
const downloadStates = new Map<string, Exclude<ShowDownloadState, 'pending'>>();
/** When each show's first download began, so a remount keeps the same deadline. */
const startedAt = new Map<string, number>();

/**
 * Venue wifi can associate without carrying traffic, so a download may never settle. Past this
 * wait the picker stops holding the skeleton and says it could not confirm the classes instead.
 */
export const SHOW_DOWNLOAD_PENDING_MAX_MS = 15_000;

/** Test seam: forget every show's download result. */
export function resetShowDownloadSettled(): void {
  downloadStates.clear();
  startedAt.clear();
}

export interface ShowDownload {
  state: ShowDownloadState;
  /** Forget an unconfirmed result and download again (the picker's Try again). */
  retry: () => void;
}

/**
 * MYK9-2917: fires the show-specific download and reports where the FIRST one for this show stands.
 * A just-set-up show has no local classes until it lands, so the picker must not claim "no classes
 * yet" while it is `pending`, nor when it ended `unconfirmed` (failure, abort, stall): that is
 * "could not confirm", never a fact about the show. A later successful run upgrades to `ok`, and
 * once `ok` a later failure never downgrades it (background syncs stay quiet). `onSettled` runs
 * after every run.
 */
export function useShowDownloadState(
  showId: string | undefined,
  onSettled: () => void
): ShowDownload {
  const [attempt, setAttempt] = useState(0);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!showId) return;
    if (!startedAt.has(showId)) startedAt.set(showId, Date.now());
    const remaining = Math.max(
      0,
      SHOW_DOWNLOAD_PENDING_MAX_MS - (Date.now() - startedAt.get(showId)!)
    );
    const giveUp = window.setTimeout(() => {
      if (!downloadStates.has(showId)) {
        downloadStates.set(showId, 'unconfirmed');
        setTick(tick => tick + 1);
      }
    }, remaining);
    void Promise.resolve()
      .then(() => syncAtShowData(showId))
      .then(
        outcome => (outcome?.success === false && !outcome.shortOnly ? 'unconfirmed' : 'ok'),
        () => 'unconfirmed' as const
      )
      .then(state => {
        window.clearTimeout(giveUp);
        if (!(state === 'unconfirmed' && downloadStates.get(showId) === 'ok')) {
          downloadStates.set(showId, state);
        }
        setTick(tick => tick + 1);
        onSettled();
      });
    return () => window.clearTimeout(giveUp);
    // onSettled is a stable closure over queryClient/showId at the call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId, attempt]);

  const retry = useCallback(() => {
    if (!showId || downloadStates.get(showId) !== 'unconfirmed') return;
    downloadStates.delete(showId);
    startedAt.delete(showId);
    setAttempt(count => count + 1);
  }, [showId]);

  return { state: showId ? (downloadStates.get(showId) ?? 'pending') : 'ok', retry };
}
