import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';

/** How long a signal waits for the rest of its burst (one score writes entries and classes). */
export const TV_SIGNAL_COLLECT_MS = 500;

/**
 * One refresh of the board at a time (MYK9-3331). Changes that arrive while a refresh runs are
 * owed exactly one trailing refresh, so the last change is never dropped and a busy ring cannot
 * stack reads on a venue's displays.
 */
export function createTVRefresher(queryClient: QueryClient, showId: string) {
  const keys = [queryKeys.tvClasses(showId), queryKeys.tvResults(showId)];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let owed = false;
  let disposed = false;

  const fetching = () =>
    keys.flatMap(queryKey =>
      queryClient.getQueryCache().findAll({ queryKey, fetchStatus: 'fetching' })
    );

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  async function run() {
    clearTimer();
    running = true;
    // A read already in flight (first load, error retry) may predate this change, and React
    // Query would hand it back instead of reading again. Let it finish first. `fetch()` on a
    // fetching query returns that same promise; its failure is the hook's to report.
    await Promise.all(fetching().map(query => query.fetch().catch(() => undefined)));
    if (!disposed) {
      owed = false;
      await Promise.all(keys.map(queryKey => queryClient.invalidateQueries({ queryKey })));
    }
    running = false;
    if (owed && !disposed) schedule();
  }

  function schedule() {
    timer ??= setTimeout(() => void run(), TV_SIGNAL_COLLECT_MS);
  }

  return {
    /** A change signal: refresh after the burst has landed. */
    changed() {
      if (running) owed = true;
      else schedule();
    },
    /** Reconnected: anything may have been missed, so catch up now. */
    catchUp() {
      if (running) owed = true;
      else void run();
    },
    /** Disconnected fallback tick. A read already under way serves as this tick's. */
    poll() {
      if (!running && !timer && fetching().length === 0) void run();
    },
    dispose() {
      disposed = true;
      clearTimer();
    },
  };
}
