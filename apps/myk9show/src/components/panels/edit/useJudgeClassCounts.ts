import { useMemo } from 'react';
import { useShowClassRows } from '@/hooks/queries/useShowClassRows';
import { useShowTrials } from '@/hooks/queries/useShowTrials';

/**
 * How many of the show's classes each judge has (MYK9-3661), counted from the same replica-first
 * class rows Reports and Overview read, so it agrees with Select classes and works offline.
 *
 * `null` means the classes are not known (still loading, or the read failed): a caller must not
 * say "No classes assigned" about a read that never happened.
 */
export function useJudgeClassCounts(
  showId: string | undefined
): ReadonlyMap<string, number> | null {
  // `always`: a trial added or deleted since the last open must be counted now.
  const trials = useShowTrials(showId ?? null, { refetchOnMount: 'always' });
  const trialIds = useMemo(() => (trials.data ?? []).map(trial => String(trial.id)), [trials.data]);
  const classes = useShowClassRows({
    showId: showId ?? '',
    trialId: 'all',
    trialIds,
    enabled: trials.isSuccess,
  });

  return useMemo(() => {
    // A failed re-read keeps the old rows; counting those would state yesterday's as today's.
    if (!trials.isSuccess || !classes.isSuccess || classes.isPlaceholderData) return null;
    const counts = new Map<string, number>();
    for (const row of classes.data ?? []) {
      const assignments = row.judge_assignments as
        Array<{ person_id?: string; status?: string | null }> | undefined;
      // A class has one judge. The replica holds only the confirmed one; the online fallback
      // read returns every status.
      const judgeId = assignments?.find(a => a.status === 'confirmed')?.person_id;
      if (judgeId) counts.set(judgeId, (counts.get(judgeId) ?? 0) + 1);
    }
    return counts;
  }, [trials.isSuccess, classes.isSuccess, classes.isPlaceholderData, classes.data]);
}
