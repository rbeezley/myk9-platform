/**
 * MYK9-3493: the public page's one judge read, and what is said from it: each trial's judges,
 * and whether any class is still without one.
 */
import { createContext, useCallback, useContext } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchShowConfirmedJudgeAssignments,
  type ConfirmedJudgeAssignment,
} from '@/services/database/_shared/judgeNamesByClass';
import { UNSET_JUDGE_LABEL } from '@/utils/classJudgeDisplay';

/**
 * The show's cancelled classes. ShowPublicLanding lists them once; the class list leaves them
 * out, and so does this judge read, so a judge with only cancelled classes is not named.
 */
export const CancelledClassIdsContext = createContext<ReadonlySet<string>>(new Set());

export function usePublicShowJudges(showId: string) {
  const cancelled = useContext(CancelledClassIdsContext);
  // A trial-level assignment has no class, so it stays.
  const offeredOnly = useCallback(
    (assignments: ConfirmedJudgeAssignment[]) =>
      assignments.filter(a => !a.classId || !cancelled.has(a.classId)),
    [cancelled]
  );
  // get_show_judges is the one anon-callable judge-name path (MYK9-985).
  return useQuery({
    queryKey: ['public-show-judges', showId],
    queryFn: async () => {
      const assignments = await fetchShowConfirmedJudgeAssignments(showId);
      // null = the read failed: throw so React Query retries instead of caching "no judges".
      if (assignments === null) throw new Error('get_show_judges failed');
      return assignments;
    },
    select: offeredOnly,
    enabled: !!showId,
    staleTime: 60_000,
  });
}

/**
 * True when every trial has its judges: every class where the classes are listed, else at least
 * one assignment on the trial.
 */
export function everyClassHasJudge(
  trials: ReadonlyArray<{ id: string; classIds: readonly string[] }>,
  assignments: readonly ConfirmedJudgeAssignment[]
): boolean {
  const classes = new Set(assignments.map(a => a.classId));
  const judgedTrials = new Set(assignments.map(a => a.trialId));
  return trials.every(trial =>
    trial.classIds.length > 0
      ? trial.classIds.every(id => classes.has(id))
      : judgedTrials.has(trial.id)
  );
}

/**
 * Trial id to the judge line under its classes. A class is judged only by an assignment on the
 * class itself, as on the secretary's Details tab, so a partly assigned trial says so.
 */
export function trialJudgeLines(
  trials: ReadonlyArray<{ id: string; classIds: readonly string[] }>,
  assignments: readonly ConfirmedJudgeAssignment[]
): Map<string, string> {
  return new Map(
    trials.map(({ id, classIds }) => {
      const own = assignments.filter(a =>
        classIds.length > 0 ? !!a.classId && classIds.includes(a.classId) : a.trialId === id
      );
      const names = new Map(
        own.flatMap(a => {
          const name = `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim();
          return name ? [[a.personId, name] as const] : [];
        })
      );
      const listed = [...names.values()].join(', ');
      const missing = classIds.some(classId => !own.some(a => a.classId === classId));
      return [
        id,
        !listed ? UNSET_JUDGE_LABEL : missing ? `${listed}, some to be announced` : listed,
      ];
    })
  );
}

/** "4 trials" beside a judge count, or what is still missing: "One judge, 4 trials" was not true. */
export function judgedTrialsPhrase(judgesComplete: boolean, trialsCount: number): string {
  if (!judgesComplete) return 'some classes to be announced';
  if (trialsCount === 0) return 'panel';
  return `${trialsCount} ${trialsCount === 1 ? 'trial' : 'trials'}`;
}
