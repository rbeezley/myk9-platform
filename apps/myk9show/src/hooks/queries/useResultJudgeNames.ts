import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchShowsJudgeNameParts } from '@/services/database/_shared/judgeNamesByClass';
import { cacheStrategies } from '@/lib/queryClient';
import type { ResultJudge } from '@/services/performanceStatsEngine';

/**
 * Confirmed judge by class id for the shows given, through the public
 * `get_show_judges` path (the result view names no judge). A class with no
 * confirmed judge is absent. A show that could not be read is an error, never
 * "no judge": a partial answer would chart part of the runs as all of them.
 */
export function useResultJudgeNames(showIds: readonly string[]) {
  const key = useMemo(() => [...new Set(showIds)].sort(), [showIds]);
  const { data, isError, refetch } = useQuery({
    queryKey: ['result-judges', key],
    queryFn: async () => {
      const byShow = await fetchShowsJudgeNameParts(key);
      if (byShow.size < key.length) throw new Error('Judge names unavailable');
      const byClass = new Map<string, ResultJudge>();
      for (const classes of byShow.values()) {
        for (const [classId, judge] of classes) {
          const name = `${judge.firstName ?? ''} ${judge.lastName ?? ''}`.trim();
          byClass.set(classId, { id: judge.personId, name });
        }
      }
      // Plain entries, so a persisted query cache gives back the same shape.
      return [...byClass];
    },
    enabled: key.length > 0,
    ...cacheStrategies.moderate,
  });
  const judgeByClass = useMemo(() => (data ? new Map(data) : undefined), [data]);
  // A failed refresh keeps the names already read.
  return { judgeByClass, isError: isError && !data, refetch };
}
