import { useCallback } from 'react';
import { queryClient, queryKeys } from '@/lib/queryClient';
import { changeSecretaryEntryStatus } from '@/services/secretary/entry-workflow';

/**
 * `changeSecretaryEntryStatus`, then the show's cached AKC submission data is marked stale. A
 * review decision moves a dog into or out of the class, and that read is kept five minutes
 * (MYK9-2703). Only that key: a bulk decision runs this once per entry.
 */
export function useStatusChangeRefreshingShowData(
  showId: string
): typeof changeSecretaryEntryStatus {
  return useCallback(
    async (...args: Parameters<typeof changeSecretaryEntryStatus>) => {
      const result = await changeSecretaryEntryStatus(...args);
      void queryClient.invalidateQueries({ queryKey: queryKeys.akcSubmissionData(showId) });
      return result;
    },
    [showId]
  );
}
