import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { refreshSelfCheckinAfterClassSync } from '@/hooks/queries/selfCheckinRefresh';
import { getPostSyncInvalidationKeys } from './replicationSyncStatus';

/**
 * Invalidate one replicated table's queries after it synced (or, for `show_payments`, uploaded). The self check-in answers left the
 * `['classes']` prefix (MYK9-3252), so a class download also sends their one shared refresh.
 */
export function invalidateSyncedTable(queryClient: QueryClient, tableName: string): void {
  void queryClient.invalidateQueries({ queryKey: [tableName] });
  // MYK9-2479: a saved desk payment reached the ledger; closeout and the forms read it under
  // `['show-payments', showId]`, whichever screen is open.
  if (tableName === 'show_payments') {
    void queryClient.invalidateQueries({ queryKey: ['show-payments'] });
    // MYK9-2480: an open Financial Report reads its money again too (any show's).
    void queryClient.invalidateQueries({
      predicate: query =>
        query.queryKey[0] === 'shows' && query.queryKey[2] === 'financial-report-forms',
    });
  }
  if (tableName === 'classes') void refreshSelfCheckinAfterClassSync(queryClient);
}

/**
 * MYK9-3700: open-spot figures are the server's, and a trial or class limit is saved on the device
 * first, so they are read again once that change has been sent up.
 */
export function invalidateOpenSpotFigures(
  queryClient: QueryClient,
  uploadedTables: readonly string[]
): void {
  if (!uploadedTables.some(table => table === 'trials' || table === 'classes')) return;
  void queryClient.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey.includes('class-availability') || queryKey.includes('judge-day-capacity'),
  });
}

/**
 * After a successful scoped `entries` pass, make the show's canonical entries
 * query read the downloaded rows (MYK9-1064). The table-level `['entries']`
 * invalidation does not reach `['shows', showId, 'entries']`, and a full pass
 * (no scope) never names a show.
 *
 * Cancel first: with no cached data TanStack reuses a fetch already in flight
 * (query-core 5.103.2 `query.js`: `cancelRefetch` only cancels when data
 * exists), and that fetch may have assembled its rows before the sync.
 * Owned by the provider, not a component, so it does not depend on who asked
 * for the pass or whether they are still mounted.
 */
export function refetchShowEntriesAfterScopedSync(
  queryClient: QueryClient,
  succeeded: readonly SucceededTable[]
): void {
  for (const showId of scopedEntriesShowIds(succeeded)) {
    const queryKey = queryKeys.showEntries(showId);
    void queryClient
      .cancelQueries({ queryKey })
      .then(() => queryClient.invalidateQueries({ queryKey }))
      .catch(() => undefined);
  }
}

type SucceededTable = { name: string; scope: string };

/** Server-only reads under `['shows', showId]`: no replicated table feeds them. */
const SERVER_ONLY_SHOW_READS: ReadonlySet<unknown> = new Set(['class-availability', 'waivers']);

/** Shows a successful scoped `entries` pass downloaded. */
const scopedEntriesShowIds = (succeeded: readonly SucceededTable[]): Set<string> =>
  new Set(
    succeeded.filter(({ name, scope }) => name === 'entries' && scope).map(({ scope }) => scope)
  );

/**
 * Invalidate the per-table queries for the tables a pass synced.
 *
 * A show's entries read lives at `['shows', showId, 'entries', ...]`, so the
 * `['shows']` prefix reaches it. That stays: a pass cannot say what changed
 * (armbands, dogs, trials and refund metadata all feed those rows). But a show
 * the same pass refetches through `refetchShowEntriesAfterScopedSync` is left
 * out here, so each mounted show-entries query refetches once per pass, not
 * twice (MYK9-1066: one class page read it, and its per-row pull metadata,
 * three times).
 *
 * `figuresFreshSince` is set when the pass uploaded nothing: a server-only show read answered
 * since that moment is left alone, so opening a page does not ask for it twice (MYK9-3883).
 */
export function invalidatePostSyncQueries(
  queryClient: QueryClient,
  tableNames: readonly string[],
  succeeded: readonly SucceededTable[] = [],
  partialRetry = false,
  figuresFreshSince?: number
): Promise<void[]> {
  const refetchedByScopedPass = scopedEntriesShowIds(succeeded);
  const keys = getPostSyncInvalidationKeys(tableNames);
  // MYK9-3215: a full pass names `shows`, which reaches the joined show queries (entries, list,
  // detail: classes, clubs, judge assignments and more feed them). A retry of only some tables does
  // not, so once any table recovered, the retry names the prefix itself. A retry that failed again
  // recovered nothing and leaves the screens alone.
  if (partialRetry && !tableNames.includes('shows') && succeeded.length > 0) {
    keys.push(['shows']);
  }
  const classRefresh = tableNames.includes('classes')
    ? [refreshSelfCheckinAfterClassSync(queryClient)]
    : [];
  return Promise.all([
    ...classRefresh,
    ...keys.map(queryKey =>
      queryClient.invalidateQueries({
        queryKey,
        predicate: query => {
          const key = query.queryKey;
          if (
            figuresFreshSince !== undefined &&
            key[0] === 'shows' &&
            SERVER_ONLY_SHOW_READS.has(key[2]) &&
            query.state.dataUpdatedAt >= figuresFreshSince
          ) {
            return false;
          }
          return !(
            key[0] === 'shows' &&
            key[2] === 'entries' &&
            refetchedByScopedPass.has(String(key[1]))
          );
        },
      })
    ),
  ]);
}
