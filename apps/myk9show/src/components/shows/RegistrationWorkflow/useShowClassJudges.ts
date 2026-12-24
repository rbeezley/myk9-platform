/**
 * MYK9-3430: who judges each class, for the class step.
 *
 * One source: the show's replicated class rows. They carry the confirmed judge's name (MYK9-494),
 * a judge change touches the class so sync picks it up, and a pick made offline is already on the
 * row. A class they cannot answer for is `undefined`: unread, never "no judge".
 */
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import type { ClassJudge, ClassJudgeState } from '@/features/_shared/judgePlacement';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';

/** Throws when a trial cannot be read, so the names already on screen are kept. */
async function readJudges(trialIds: readonly string[]): Promise<Map<string, ClassJudge | null>> {
  const trials = await Promise.all(
    trialIds.map(id => replicatedClassesTable.getClassesByTrial(id))
  );
  const judges = new Map<string, ClassJudge | null>();
  for (const row of trials.flat()) {
    const name = row.judgeName?.trim();
    if (name && !isUnsetJudgeName(name)) judges.set(row.id, { key: row.judgeId || name, name });
    // A judge id with no name is a pick whose name has not arrived: unread, not "none".
    else if (row.judgeResolved === true && !row.judgeId) judges.set(row.id, null);
  }
  return judges;
}

export function useShowClassJudges(showId: string, trialIds: readonly string[]) {
  const queryClient = useQueryClient();
  const [retrying, setRetrying] = useState(false);

  useEffect(
    () =>
      replicatedClassesTable.subscribe(
        () =>
          void queryClient.invalidateQueries({
            queryKey: [...queryKeys.showJudges(showId), 'by-class'],
          }),
        { emitCurrent: false }
      ),
    [queryClient, showId]
  );

  const { data, isFetched, refetch } = useQuery({
    queryKey: [...queryKeys.showJudges(showId), 'by-class', trialIds],
    queryFn: () => readJudges(trialIds),
    enabled: trialIds.length > 0,
    networkMode: 'always',
    retry: false,
    refetchOnMount: 'always',
  });

  const judgeOf = useCallback((classId: string): ClassJudgeState => data?.get(classId), [data]);

  /** Sync the show's classes again, which looks the judges up again. */
  const retry = async () => {
    setRetrying(true);
    try {
      await Promise.allSettled(
        trialIds.map(id => replicatedClassesTable.sync(id, { forceFullSync: true }))
      );
      await refetch();
    } finally {
      setRetrying(false);
    }
  };

  // Fetched, not "not pending": a retry with nothing cached is pending again, and still unread.
  return { judgeOf, settled: isFetched, retrying, retry: () => void retry() };
}
