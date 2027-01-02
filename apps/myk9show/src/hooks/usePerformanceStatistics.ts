/**
 * Composition hook: merges platform results + manual results for a specific dog,
 * then computes performance statistics.
 */
import { useMemo } from 'react';
import { useDogResultSources } from '@/hooks/useDogResultSources';
import { countUnreleased, onlyReleasedResults } from '@/hooks/queries/releasedExhibitorResults';
import type { ManualResult } from '@/types/manual-result-types';
import { computePerformanceStats, type PerformanceStats } from '@/services/performanceStatsEngine';

const NO_MANUAL_RESULTS: ManualResult[] = [];

export function usePerformanceStatistics(
  dogId: string,
  /** Reads judge names for the by-judge chart; a summary does not need them. */
  { withJudges = false }: { withJudges?: boolean } = {}
) {
  const { platform, manual, platformResults, judges } = useDogResultSources(dogId, {
    withJudges,
    refreshWhileOpen: withJudges,
  });
  const { isLoading: loadingResults, isError: errorResults, refetch: refetchResults } = platform;
  const {
    data: manualResults = NO_MANUAL_RESULTS,
    isLoading: loadingManual,
    isError: errorManual,
    refetch: refetchManual,
  } = manual;

  const isLoading = loadingResults || loadingManual;
  const isError = errorResults || errorManual;

  const refetch = () => {
    void refetchResults();
    void refetchManual();
  };

  const unreleasedCount = useMemo(() => countUnreleased(platformResults), [platformResults]);

  const dogResults = useMemo(() => onlyReleasedResults(platformResults), [platformResults]);
  const { judgeByClass } = judges;

  const stats = useMemo<PerformanceStats | null>(() => {
    if (isLoading || isError) return null;
    return computePerformanceStats(dogResults, manualResults, judgeByClass);
  }, [isLoading, isError, dogResults, manualResults, judgeByClass]);

  return {
    stats,
    unreleasedCount,
    isLoading,
    isError,
    refetch,
    judgeStatus: judges.status,
    retryJudges: () => void judges.refetch(),
  };
}
