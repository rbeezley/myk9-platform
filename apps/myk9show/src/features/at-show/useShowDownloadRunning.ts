import { useCallback, useEffect, useRef, useState } from 'react';
import { syncAtShowData } from './atShowDataAdapter';

export interface ShowDownloadRunning {
  /** True while the show-specific download this mount (or Try again) started is running. */
  running: boolean;
  /** Download the show again, then re-read: the picker's explicit Try again. */
  rerun: () => void;
}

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
): ShowDownloadRunning {
  const [settledShowId, setSettledShowId] = useState<string | undefined>();
  const [runningAgain, setRunningAgain] = useState(false);
  const onSettledRef = useRef(onSettled);
  useEffect(() => {
    onSettledRef.current = onSettled;
  });

  const run = useCallback(
    (id: string, isCancelled: () => boolean) =>
      Promise.resolve()
        .then(() => syncAtShowData(id))
        .catch(() => {})
        .then(() => onSettledRef.current())
        .catch(() => {})
        .finally(() => {
          if (isCancelled()) return;
          setSettledShowId(id);
          setRunningAgain(false);
        }),
    []
  );

  useEffect(() => {
    if (!showId) return;
    let cancelled = false;
    void run(showId, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [showId, run]);

  const rerun = useCallback(() => {
    if (!showId) return;
    setRunningAgain(true);
    void run(showId, () => false);
  }, [showId, run]);

  return { running: !!showId && (settledShowId !== showId || runningAgain), rerun };
}
