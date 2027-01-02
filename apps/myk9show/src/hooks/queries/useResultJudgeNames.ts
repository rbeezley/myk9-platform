import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchShowsJudgeNameParts } from '@/services/database/_shared/judgeNamesByClass';
import { cacheStrategies } from '@/lib/queryClient';

/**
 * Confirmed judge name by class id for the shows given, through the public
 * `get_show_judges` path (the result view names no judge). A class with no
 * confirmed judge, or a show that could not be read, is simply absent.
 */
export function useResultJudgeNames(
  showIds: readonly string[]
): ReadonlyMap<string, string> | undefined {
  const key = useMemo(() => [...new Set(showIds)].sort(), [showIds]);
  const { data } = useQuery({
    queryKey: ['result-judge-names', key],
    queryFn: async () => {
      const byShow = await fetchShowsJudgeNameParts(key);
      const byClass = new Map<string, string>();
      for (const classes of byShow.values()) {
        for (const [classId, judge] of classes) {
          byClass.set(classId, `${judge.firstName ?? ''} ${judge.lastName ?? ''}`.trim());
        }
      }
      // Plain entries, so a persisted query cache gives back the same shape.
      return [...byClass];
    },
    enabled: key.length > 0,
    ...cacheStrategies.moderate,
  });
  return useMemo(() => (data ? new Map(data) : undefined), [data]);
}
