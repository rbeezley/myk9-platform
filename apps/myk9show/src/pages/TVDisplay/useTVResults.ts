import { useQuery } from '@tanstack/react-query';
import { queryKeys, cacheStrategies } from '@/lib/queryClient';
import { getTVDisplayResults } from '@/services/database/tv-display';
import { useTVJudgeNames } from './useTVJudgeNames';
import { TVCompletedClass } from './types';

interface TVResultsResult {
  completedClasses: TVCompletedClass[];
  isLoading: boolean;
  error: Error | null;
}

export function useTVResults(showId: string, trialId?: string): TVResultsResult {
  const loadJudgeNames = useTVJudgeNames(showId);
  const { data, isLoading, error } = useQuery({
    queryKey: [...queryKeys.tvResults(showId), trialId],
    queryFn: () => getTVDisplayResults(showId, trialId, loadJudgeNames),
    ...cacheStrategies.realtime,
    enabled: !!showId,
    refetchInterval: query => (query.state.status === 'error' ? 30_000 : false),
  });

  return {
    completedClasses: data ?? [],
    isLoading,
    error: error as Error | null,
  };
}
