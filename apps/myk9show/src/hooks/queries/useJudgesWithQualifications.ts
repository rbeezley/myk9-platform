/**
 * Hook for fetching judges with their qualifications.
 * Used by ShowEditForm's Judges tab for judge assignment.
 */

import { useQuery } from '@tanstack/react-query';
import { getJudgesWithQualifications } from '@/services/database/judges';
import { mapDatabaseToUser } from '@/services/mappers/userMappers';
import { judgeListCopyKey, rememberJudgeList } from '@/features/judges/judgeListDeviceCopy';

/**
 * 'always': refetch on every window focus (the Edit Show reason below). 'when-stale': refetch
 * on focus or reconnect only once staleTime has passed, for a show-day screen whose tablet
 * switches apps and drops venue Wi-Fi all day.
 */
export type JudgeListRefresh = 'always' | 'when-stale';

export const useJudgesWithQualifications = (
  enabled = true,
  refresh: JudgeListRefresh = 'always'
) => {
  return useQuery({
    queryKey: ['judges', 'withQualifications'],
    queryFn: async () => {
      // Captured before the await so a late answer cannot land under the next account.
      const copyKey = judgeListCopyKey();
      const { data, error } = await getJudgesWithQualifications();
      if (error) throw error;
      const judges = data.map(mapDatabaseToUser);
      // MYK9-3139: the class judge picker uses this copy only while the live list is unavailable.
      rememberJudgeList(judges, copyKey);
      return judges;
    },
    staleTime: 5 * 60 * 1000,
    // Refetch whenever the window regains focus, even inside staleTime: the Edit
    // Show judge warning links to a judge record in another tab, and the
    // qualification added there must show when the secretary returns.
    refetchOnWindowFocus: refresh === 'always' ? 'always' : true,
    ...(refresh === 'when-stale' && { refetchOnReconnect: true }),
    enabled,
  });
};
