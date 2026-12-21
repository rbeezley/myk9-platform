import { useMemo } from 'react';

import { resolveOverviewJudgesWithRoster } from '@/components/shows/overview/overviewJudges';
import { useShowJudges } from '@/hooks/queries/useShowJudges';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isQueryCurrent } from '@/lib/queryIsCurrent';
import type { ShowJudgeAssignment } from '@/types/judge-types';

/**
 * MYK9-3285: the show's judges, read once the same way by every surface that checks what
 * publishing needs (Show Desk, Needs Attention, the Entry Forms status card).
 *
 * `judges` is for display and may use a cached roster. `forChecks` is the same list only while the
 * roster read is current; while it is loading, failed or stale it is `undefined`, which the
 * premium requirements treat as "judges not checked" (a floor, never "no judges assigned").
 */
export function useShowJudgesForChecks(
  showId: string | undefined,
  assignedJudges: readonly ShowJudgeAssignment[] | null | undefined,
  classes: readonly { id: string; judgeName?: string | null; judgeId?: string | null | undefined }[]
): {
  judges: ShowJudgeAssignment[];
  forChecks: ShowJudgeAssignment[] | undefined;
  /** The roster read is on its way (not failed, not offline). */
  loading: boolean;
} {
  const rosterQuery = useShowJudges(showId);
  const isOnline = useIsOnline();
  const current = isQueryCurrent(rosterQuery, isOnline);
  const roster = rosterQuery.data;
  const judges = useMemo(
    () => resolveOverviewJudgesWithRoster(assignedJudges, roster, classes),
    [assignedJudges, classes, roster]
  );
  return { judges, forChecks: current ? judges : undefined, loading: rosterQuery.isLoading };
}
