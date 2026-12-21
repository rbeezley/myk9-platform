import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { replicatedPaperworkPrintsTable } from '@/services/replication';
import { assertScopeNotForeign } from '@/services/replication/scopeAccountStamp';
import { subscribeToShowChanges } from '@/features/show-live-sync/showChangeSignal';

export function useShowPaperworkPrints(showId: string) {
  const queryClient = useQueryClient();
  /**
   * Whether the last SERVER sync failed.
   *
   * `useQuery` below reads IndexedDB, so it succeeds even when the server read
   * did not — and `sync()` resolves with `{ success: false, error }` rather
   * than rejecting. So `isError` alone is effectively always false, and a
   * caller asking "could I load the confirmations?" got a confident yes while
   * showing an empty list. For the print reminder that is the difference
   * between "nothing is printed" and "I could not find out" (MYK9-228).
   */
  const [syncFailed, setSyncFailed] = useState(false);
  /**
   * The show whose first refresh has fully settled: the server sync finished (either way) AND the
   * IndexedDB re-read after it has landed. Until then the rows in hand may be an empty history from
   * before the sync, so a count built on them is not known yet (MYK9-3254, Codex rounds 4 and 5).
   * Later realtime resyncs do not reopen it.
   */
  const [settledShowId, setSettledShowId] = useState<string | null>(null);
  // The show this hook serves now: a slower sync for a show left behind must not settle this one.
  const currentShowId = useRef(showId);
  const queryKey = ['show-desk', 'paperwork-prints', showId] as const;

  // Resolves once the active IndexedDB read has refetched (React Query waits for active refetches).
  const invalidate = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: ['show-desk', 'paperwork-prints', showId],
      }),
    [queryClient, showId]
  );
  const resync = useCallback(() => {
    const forShow = showId;
    const isCurrent = () => currentShowId.current === forShow;
    void replicatedPaperworkPrintsTable
      .sync(forShow)
      .then(result => {
        if (!isCurrent()) return undefined;
        setSyncFailed(!result?.success);
        return invalidate();
      })
      .catch(() => {
        if (isCurrent()) setSyncFailed(true);
      })
      .finally(() => {
        if (isCurrent()) setSettledShowId(forShow);
      });
  }, [invalidate, showId]);

  useEffect(() => {
    currentShowId.current = showId;
    const unsubscribeLocal = replicatedPaperworkPrintsTable.subscribe(() => void invalidate());
    const unsubscribeRealtime = subscribeToShowChanges(showId, signal => {
      if (signal.table === 'paperwork_prints') resync();
    });
    resync();
    return () => {
      unsubscribeLocal();
      unsubscribeRealtime();
    };
  }, [invalidate, resync, showId]);

  const query = useQuery({
    queryKey,
    queryFn: async () => {
      // Another account's synced show is an error here, never its rows or an
      // empty list (MYK9-1133); the sync above restamps the show for this one.
      await assertScopeNotForeign(replicatedPaperworkPrintsTable, showId);
      return replicatedPaperworkPrintsTable.getByShow(showId);
    },
    // IndexedDB only: never pause it for the network (MYK9-955 offline reload).
    networkMode: 'always',
  });

  // Existing callers keep reading `data`/`isError` unchanged; `syncFailed` and
  // `syncPending` are additive.
  return { ...query, syncFailed, syncPending: settledShowId !== showId, resync };
}
