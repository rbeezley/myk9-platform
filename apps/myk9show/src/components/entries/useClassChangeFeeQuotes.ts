/**
 * The server's fee quotes for the Class changes list (MYK9-2571): ONE batch query
 * for every waiting request that names a class, loaded apart from the list so a
 * slow or failed quote never holds up the requests or their Accept and Decline.
 *
 * While the query is fetching (a first load or a refresh) no card shows an
 * amount, so a refresh never shows the previous one. Pending, failed, offline
 * or unquoted shows no fee line.
 */
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { useQueryOnlineStatus } from '@/hooks/guestServerRead';
import {
  classChangeFeePairKey,
  quoteClassChangeFeesBatch,
  type ClassChangeFeePair,
  type ClassChangeFeeQuote,
} from '@/services/database/entries/classChangeRequests';

export interface ClassChangeFeeQuotes {
  /** The quote for this request and class; undefined when it may not be shown. */
  quoteFor: (
    entryId: string,
    toClassId: string | null | undefined
  ) => ClassChangeFeeQuote | undefined;
  /** Ask the server again (the list's Refresh); nothing when offline or empty. */
  refetch: () => Promise<unknown>;
}

export function useClassChangeFeeQuotes(
  showId: string,
  pairs: readonly ClassChangeFeePair[]
): ClassChangeFeeQuotes {
  const isOnline = useQueryOnlineStatus();
  // Sorted, so the same requests always make the same key.
  const sorted = [...pairs].sort((a, b) =>
    classChangeFeePairKey(a.entryId, a.toClassId).localeCompare(
      classChangeFeePairKey(b.entryId, b.toClassId)
    )
  );
  const pairsKey = sorted
    .map(pair => classChangeFeePairKey(pair.entryId, pair.toClassId))
    .join(',');
  const enabled = isOnline && sorted.length > 0;
  const query = useQuery({
    queryKey: queryKeys.classChangeFeeQuotesBatch(showId, pairsKey),
    queryFn: () => quoteClassChangeFeesBatch(sorted),
    enabled,
    staleTime: 0,
  });
  const usable = isOnline && query.isSuccess && !query.isFetching ? query.data : undefined;
  return {
    quoteFor: (entryId, toClassId) =>
      usable && toClassId ? usable[classChangeFeePairKey(entryId, toClassId)] : undefined,
    // refetch() ignores `enabled`, so offline or with nothing to quote it asks nothing.
    refetch: () => (enabled ? query.refetch() : Promise.resolve()),
  };
}
