import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import {
  isActiveJudgeAssignmentStatus,
  subscribeToJudgeAssignmentChanges,
} from '@/services/database/judges';
import { readJudgeAssignmentsOrThrow } from '@/services/database/judges/assignmentReads';

/** The people already on this show as judges, at show or class level, from this device's copy. */
export function useShowJudgeIds(showId: string) {
  const queryClient = useQueryClient();
  const queryKey = ['show-judge-ids', showId];

  useEffect(
    () =>
      subscribeToJudgeAssignmentChanges(
        () => void queryClient.invalidateQueries({ queryKey: ['show-judge-ids', showId] })
      ),
    [queryClient, showId]
  );

  return useQuery({
    queryKey,
    queryFn: async () => {
      const rows = await readJudgeAssignmentsOrThrow();
      return rows
        .filter(row => row.showId === showId && isActiveJudgeAssignmentStatus(row.status))
        .map(row => row.personId);
    },
    networkMode: 'always',
    refetchOnMount: 'always',
  });
}
