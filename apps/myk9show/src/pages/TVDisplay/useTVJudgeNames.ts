import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { fetchJudgeNamesByClass } from '@/services/database/_shared/judgeNamesByClass';

/**
 * One judge read for the board and the results when they refresh together (MYK9-3331). Only a
 * read still in flight is shared; nothing is kept afterwards, so every refresh reads fresh.
 */
export function useTVJudgeNames(showId: string) {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      queryClient.fetchQuery({
        // Deliberately outside the tvClasses/tvResults prefixes the refresh invalidates.
        queryKey: ['tv', 'judges', showId],
        queryFn: () => fetchJudgeNamesByClass(showId),
        staleTime: 0,
        gcTime: 0,
      }),
    [queryClient, showId]
  );
}
