import { useMemo } from 'react';
import { hasDisplayableJudgeName } from '@/components/shows/overview/overviewJudges';
import { useShowClassRows } from '@/hooks/queries/useShowClassRows';
import { useShowTrials } from '@/hooks/queries/useShowTrials';
import type { ShowJudgeAssignment } from '@/types/judge-types';

export interface ClassJudge {
  name: string;
  classIds: string[];
}

interface ClassJudgeRow {
  id?: unknown;
  judge_assignments?: unknown;
}

/**
 * Who judges the show's classes, from the same replica-first class rows Reports and Overview read,
 * so a judge picked a moment ago is here at once, online and offline (MYK9-3721). The show's own
 * judge list comes from `judge_assignments`, which a class pick only reaches on the next sync.
 *
 * `judges` is `null` when the classes are not known (still loading, or the read failed).
 */
export function useClassJudges(showId: string | undefined): {
  judges: ReadonlyMap<string, ClassJudge> | null;
  loading: boolean;
} {
  // `always`: a trial added or deleted since the last open must be counted now.
  const trials = useShowTrials(showId ?? null, { refetchOnMount: 'always' });
  const trialIds = useMemo(() => (trials.data ?? []).map(trial => String(trial.id)), [trials.data]);
  const classes = useShowClassRows({
    showId: showId ?? '',
    trialId: 'all',
    trialIds,
    enabled: trials.isSuccess,
  });

  const judges = useMemo(() => {
    // A failed re-read keeps the old rows; reading those would state yesterday's as today's.
    if (!trials.isSuccess || !classes.isSuccess || classes.isPlaceholderData) return null;
    const byJudge = new Map<string, ClassJudge>();
    for (const row of (classes.data ?? []) as ClassJudgeRow[]) {
      const assignments = row.judge_assignments as
        | Array<{
            person_id?: string;
            status?: string | null;
            people?: { first_name?: string | null; last_name?: string | null } | null;
          }>
        | undefined;
      // A class has one judge. The replica holds only the confirmed one; the online fallback
      // read returns every status.
      const confirmed = assignments?.find(a => a.status === 'confirmed');
      if (!confirmed?.person_id) continue;
      const name = [confirmed.people?.first_name, confirmed.people?.last_name]
        .filter(Boolean)
        .join(' ');
      const judge = byJudge.get(confirmed.person_id) ?? { name, classIds: [] };
      judge.name ||= name;
      judge.classIds.push(String(row.id));
      byJudge.set(confirmed.person_id, judge);
    }
    return byJudge;
  }, [trials.isSuccess, classes.isSuccess, classes.isPlaceholderData, classes.data]);

  return { judges, loading: trials.isLoading || classes.isLoading };
}

/** How many classes each judge has (MYK9-3661). `null`, not zero, while the classes are unknown. */
export function judgeClassCounts(
  classJudges: ReadonlyMap<string, ClassJudge> | null
): ReadonlyMap<string, number> | null {
  return classJudges && new Map([...classJudges].map(([id, judge]) => [id, judge.classIds.length]));
}

/**
 * The show's judge list with its class judges, for reading only: what Edit show saves stays the
 * list its form holds, so nothing here may be written into the form.
 */
export function withClassJudges(
  assigned: readonly ShowJudgeAssignment[],
  classJudges: ReadonlyMap<string, ClassJudge> | null
): ShowJudgeAssignment[] {
  if (!classJudges) return [...assigned];
  const listed = new Set(assigned.map(judge => judge.judgeId));
  const fromClasses = [...classJudges]
    .filter(([judgeId, judge]) => !listed.has(judgeId) && hasDisplayableJudgeName(judge.name))
    .map(([judgeId, judge]) => ({
      judgeId,
      judgeName: judge.name,
      assignedDate: '',
      assignedClasses: judge.classIds,
      hasShowLevelAssignment: false,
    }));
  return [
    ...assigned.map(judge => {
      const own = classJudges.get(judge.judgeId);
      if (!own) return judge;
      return {
        ...judge,
        assignedClasses: [...new Set([...(judge.assignedClasses ?? []), ...own.classIds])],
      };
    }),
    ...fromClasses,
  ];
}
