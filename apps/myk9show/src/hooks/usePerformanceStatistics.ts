/**
 * Composition hook: merges platform results + manual results for a specific dog,
 * then computes performance statistics.
 */
import { useMemo } from 'react';
import { useExhibitorResults } from '@/hooks/queries/useExhibitorResults';
import { countUnreleased, onlyReleasedResults } from '@/hooks/queries/releasedExhibitorResults';
import { useManualResultsQuery } from '@/hooks/queries/useManualResultsDatabase';
import { useResultJudgeNames } from '@/hooks/queries/useResultJudgeNames';
import { computePerformanceStats, type PerformanceStats } from '@/services/performanceStatsEngine';

export function usePerformanceStatistics(
  dogId: string,
  /** Reads judge names for the by-judge chart; a summary does not need them. */
  { withJudges = false }: { withJudges?: boolean } = {}
) {
  const {
    data: allExhibitorResults = [],
    isLoading: loadingResults,
    isError: errorResults,
    refetch: refetchResults,
  } = useExhibitorResults(dogId, { refreshWhileOpen: withJudges });
  const {
    data: manualResults = [],
    isLoading: loadingManual,
    isError: errorManual,
    refetch: refetchManual,
  } = useManualResultsQuery(dogId);

  const isLoading = loadingResults || loadingManual;
  const isError = errorResults || errorManual;

  const refetch = () => {
    void refetchResults();
    void refetchManual();
  };

  const unreleasedCount = useMemo(
    () => countUnreleased(allExhibitorResults.filter(r => r.dogId === dogId)),
    [allExhibitorResults, dogId]
  );

  const dogResults = useMemo(
    () => onlyReleasedResults(allExhibitorResults).filter(r => r.dogId === dogId),
    [allExhibitorResults, dogId]
  );
  const judges = useResultJudgeNames(withJudges ? dogResults.map(r => r.showId) : []);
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
    judgesFailed: judges.isError,
    retryJudges: () => void judges.refetch(),
  };
}
