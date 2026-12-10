import { useEffect, useState } from 'react';
import { syncAtShowData } from './atShowDataAdapter';

export type ShowDownloadState = 'pending' | 'ok' | 'unconfirmed';

/**
 * Per-show result of the first show-specific download (`syncAtShowData`) on this device session.
 * Module scope on purpose: a remount during a routine poll must not bring the skeleton back
 * (docs/INTENT.md: later syncs stay in the background), and a stalled show must not restart its wait.
 * `unconfirmed` = the download failed, was aborted, or outlived the wait: we cannot say what the show holds.
 */
const downloadStates = new Map<string, Exclude<ShowDownloadState, 'pending'>>();

/**
 * Venue wifi can associate without carrying traffic, so a download may never settle. Past this
 * wait the picker stops holding the skeleton and says it could not confirm the classes instead.
 */
export const SHOW_DOWNLOAD_PENDING_MAX_MS = 15_000;

/** Test seam: forget every show's download result. */
export function resetShowDownloadSettled(): void {
  downloadStates.clear();
}

/**
 * MYK9-2917: fires the show-specific download and reports where the FIRST one for this show stands.
 * A just-set-up show has no local classes until it lands, so the picker must not claim "no classes
 * yet" while it is `pending`, nor when it ended `unconfirmed` (failure, abort, stall): that is
 * "could not confirm", never a fact about the show. A later successful run upgrades to `ok`.
 * `onSettled` runs after every run.
 */
export function useShowDownloadState(
  showId: string | undefined,
  onSettled: () => void
): ShowDownloadState {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!showId) return;
    const giveUp = window.setTimeout(() => {
      if (!downloadStates.has(showId)) {
        downloadStates.set(showId, 'unconfirmed');
        setTick(tick => tick + 1);
      }
    }, SHOW_DOWNLOAD_PENDING_MAX_MS);
    void Promise.resolve()
      .then(() => syncAtShowData(showId))
      .then(
        outcome => (outcome?.success === false && !outcome.shortOnly ? 'unconfirmed' : 'ok'),
        () => 'unconfirmed' as const
      )
      .then(state => {
        window.clearTimeout(giveUp);
        downloadStates.set(showId, state);
        setTick(tick => tick + 1);
        onSettled();
      });
    return () => window.clearTimeout(giveUp);
    // onSettled is a stable closure over queryClient/showId at the call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId]);

  if (!showId) return 'ok';
  return downloadStates.get(showId) ?? 'pending';
}
