import { useEffect, useRef } from 'react';
import { onlineManager } from '@tanstack/react-query';

/**
 * Waits between quiet re-reads while the list's error card is up: soon at
 * first, then no more often than every 30 s. The last value repeats.
 */
export const LIST_RECOVERY_DELAYS_MS = [5_000, 10_000, 20_000, 30_000] as const;

/**
 * While `failed` is true, re-read the list quietly by itself (MYK9-2781).
 *
 * A cold device's first read can fail for reasons that clear on their own: the
 * show's first sync failed fast, landed after the tab stopped waiting, or the
 * account was not settled yet. The error card stays honest ("we don't know")
 * and keeps Try again, but the tab no longer needs that press to recover: it
 * re-reads on a backoff while the browser is online, and at once when the
 * browser comes back online. Offline it waits; a re-read there can only fail.
 *
 * `reread` resolves true when the list loaded; the caller clears `failed`,
 * which ends the loop. One re-read at a time; unmount or `failed` going false
 * stops it.
 */
export function useListLoadRecovery(failed: boolean, reread: () => Promise<boolean>): void {
  const rereadRef = useRef(reread);
  useEffect(() => {
    rereadRef.current = reread;
  });

  useEffect(() => {
    if (!failed) return;
    let stopped = false;
    let running = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      if (stopped) return;
      clearTimeout(timer);
      const delay = LIST_RECOVERY_DELAYS_MS[Math.min(attempt, LIST_RECOVERY_DELAYS_MS.length - 1)];
      timer = setTimeout(run, delay);
    };

    const run = async () => {
      if (stopped || running) return;
      if (!onlineManager.isOnline()) return; // the online listener restarts it
      running = true;
      attempt += 1;
      let loaded = false;
      try {
        loaded = await rereadRef.current();
      } catch {
        loaded = false;
      } finally {
        running = false;
      }
      if (!loaded) schedule();
    };

    const unsubscribe = onlineManager.subscribe(online => {
      if (online && !running) {
        clearTimeout(timer);
        void run();
      }
    });
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [failed]);
}
