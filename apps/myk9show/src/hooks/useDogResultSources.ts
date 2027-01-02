/**
 * The one read of a dog's results: myK9 runs, hand-added runs and the judges of
 * the former. The Results charts and the list under them both read through here,
 * so they always work from the same rows (MYK9-3910).
 */
import { useMemo } from 'react';
import { useExhibitorResults } from '@/hooks/queries/useExhibitorResults';
import { useManualResultsQuery } from '@/hooks/queries/useManualResultsDatabase';
import { useResultJudgeNames } from '@/hooks/queries/useResultJudgeNames';

export function useDogResultSources(
  dogId: string,
  {
    withJudges,
    refreshWhileOpen,
  }: {
    withJudges: boolean;
    /** True for one reader per page: it owns the poll timer and replica subscription. */
    refreshWhileOpen: boolean;
  }
) {
  const platform = useExhibitorResults(dogId, { refreshWhileOpen });
  const manual = useManualResultsQuery(dogId);
  const allResults = platform.data;
  const platformResults = useMemo(
    () => (allResults ?? []).filter(r => r.dogId === dogId),
    [allResults, dogId]
  );
  const judges = useResultJudgeNames(withJudges ? platformResults.map(r => r.showId) : []);

  return { platform, manual, platformResults, judges };
}
