import { useQuery } from '@tanstack/react-query';
import { queryKeys, cacheStrategies } from '@/lib/queryClient';
import { getTVDisplayData } from '@/services/database/tv-display';
import { useTVJudgeNames } from './useTVJudgeNames';
import { TVShowInfo, TVClass } from './types';

interface TVDataResult {
  show: TVShowInfo | null;
  classes: TVClass[];
  isLoading: boolean;
  error: Error | null;
}

export function useTVData(showId: string, trialId?: string): TVDataResult {
  const loadJudgeNames = useTVJudgeNames(showId);
  const { data, isLoading, error } = useQuery({
    queryKey: [...queryKeys.tvClasses(showId), trialId],
    queryFn: () => getTVDisplayData(showId, trialId, loadJudgeNames),
    ...cacheStrategies.realtime,
    enabled: !!showId,
    refetchInterval: query => (query.state.status === 'error' ? 30_000 : false),
  });

  return {
    show: data?.show ?? null,
    classes: data?.classes ?? [],
    isLoading,
    error: error as Error | null,
  };
}
