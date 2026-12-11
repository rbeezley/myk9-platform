import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { syncAtShowData } from './atShowDataAdapter';

export interface ShowDownloadRunning {
  /**
   * True only while the FIRST show-specific download this session (or an explicit Try again) is
   * running. Later visits still re-download, but in the background, so a recovery screen or a
   * proven-empty picker stays on screen (docs/INTENT.md: sync stays in the background).
   */
  running: boolean;
  /** Download the show again, then re-read: the picker's explicit Try again. */
  rerun: () => void;
}

/**
 * Shows whose show-specific download has finished (success or failure) at least once this session,
 * kept per QueryClient: the client lives exactly as long as the app session, and a test that builds
 * a fresh client starts a fresh session, so no state leaks between shuffled tests (MYK9-2940).
 * Whether the show's classes are on the device is still answered by the persisted hydration proof;
 * this only says whether the picker must wait behind a skeleton for a first attempt.
 */
const settledShowsByClient = new WeakMap<QueryClient, Set<string>>();

function settledShowsOf(client: QueryClient): Set<string> {
  let settled = settledShowsByClient.get(client);
  if (!settled) {
    settled = new Set();
    settledShowsByClient.set(client, settled);
  }
  return settled;
}

/**
 * MYK9-2917: fires this show's show-specific download (`syncAtShowData`) on every mount and
 * reports whether the picker must block on it. MYK9-2940: blocking is reserved for the first
 * attempt this session and an explicit Try again; a revisit re-downloads silently, so a failed
 * show reopens on its recovery screen instead of a skeleton for up to the download deadline.
 *
 * `onSettled` runs after every run, on failure too, and is awaited before `running` turns false, so
 * the picker's own re-reads (class list, hydration proof) have finished by then and an empty state
 * is never read off the stale pre-download result. A run for a show the picker has since left skips
 * it, so it cannot invalidate the new show's queries.
 */
export function useShowDownloadRunning(
  showId: string | undefined,
  onSettled: () => void | Promise<unknown>
): ShowDownloadRunning {
  const settledShowIds = settledShowsOf(useQueryClient());
  const [, setSettledTick] = useState(0);
  const [rerunShowId, setRerunShowId] = useState<string | undefined>();
  const onSettledRef = useRef(onSettled);
  const showIdRef = useRef(showId);
  useEffect(() => {
    onSettledRef.current = onSettled;
    showIdRef.current = showId;
  });

  const run = useCallback(
    (id: string, isCancelled: () => boolean) =>
      Promise.resolve()
        .then(() => syncAtShowData(id))
        .catch(() => {})
        .then(() => {
          if (isCancelled() || showIdRef.current !== id) return 'skipped' as const;
          return Promise.resolve()
            .then(() => onSettledRef.current())
            .then(
              () => 'settled' as const,
              () => 'settled' as const
            );
        })
        .then(outcome => {
          // Only a run whose re-reads finished may end the first-attempt wait: a skipped run (a
          // StrictMode double mount, or the picker left the show) leaves the proof stale.
          if (outcome === 'settled') settledShowIds.add(id);
          setRerunShowId(current => (current === id ? undefined : current));
          if (isCancelled()) return;
          setSettledTick(tick => tick + 1);
        }),
    [settledShowIds]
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
    setRerunShowId(showId);
    void run(showId, () => false);
  }, [showId, run]);

  return { running: !!showId && (rerunShowId === showId || !settledShowIds.has(showId)), rerun };
}
