import { useEffect, useState } from 'react';
import { syncAtShowData } from './atShowDataAdapter';

/**
 * MYK9-2917: fires this show's show-specific download (`syncAtShowData`) and reports whether the
 * download this mount started is still running. Deliberately NOT remembered across mounts: whether
 * the show's classes are on the device is answered by the persisted hydration proof, not by a
 * session flag. This only tells the picker "wait, the proof may be about to change".
 *
 * `onSettled` runs after every run, on failure too, and is awaited before `running` turns false, so
 * the picker's own re-reads (class list, hydration proof) have finished by then and an empty state
 * is never read off the stale pre-download result.
 */
export function useShowDownloadRunning(
  showId: string | undefined,
  onSettled: () => void | Promise<unknown>
): boolean {
  const [settledShowId, setSettledShowId] = useState<string | undefined>();

  useEffect(() => {
    if (!showId) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => syncAtShowData(showId))
      .catch(() => {})
      .then(() => onSettled())
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSettledShowId(showId);
      });
    return () => {
      cancelled = true;
    };
    // onSettled is a stable closure over queryClient/showId at the call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId]);

  return !!showId && settledShowId !== showId;
}
