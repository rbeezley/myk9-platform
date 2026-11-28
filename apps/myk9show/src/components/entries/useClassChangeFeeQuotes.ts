/**
 * The server's fee quote for each class change request (MYK9-2571), one query
 * per request, loaded apart from the list so a slow or failed quote never holds
 * up the requests or their Accept and Decline. A request whose quote is pending,
 * failed or offline has no entry here, and its line shows no fee.
 */
import { useQueries } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { useQueryOnlineStatus } from '@/hooks/guestServerRead';
import {
  quoteClassChangeFees,
  type ClassChangeFeeQuote,
} from '@/services/database/entries/classChangeRequests';

export interface ClassChangeFeeAsk {
  entryId: string;
  targetClassId: string;
}

export function useClassChangeFeeQuotes(
  showId: string,
  asks: readonly ClassChangeFeeAsk[]
): Readonly<Record<string, ClassChangeFeeQuote>> {
  const isOnline = useQueryOnlineStatus();
  const results = useQueries({
    queries: asks.map(({ entryId, targetClassId }) => ({
      queryKey: queryKeys.classChangeFeeQuote(showId, entryId, [targetClassId]),
      // null, not undefined: React Query refuses undefined data.
      queryFn: async () =>
        (await quoteClassChangeFees(entryId, [targetClassId]))[targetClassId] ?? null,
      enabled: isOnline,
      staleTime: 0,
    })),
  });
  const quotes: Record<string, ClassChangeFeeQuote> = {};
  asks.forEach(({ entryId }, index) => {
    const result = results[index];
    if (isOnline && result?.isSuccess && result.data) quotes[entryId] = result.data;
  });
  return quotes;
}
