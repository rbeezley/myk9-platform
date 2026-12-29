import { useMemo } from 'react';
import { hasDisplayableJudgeName } from '@/components/shows/overview/overviewJudges';
import { formatPremiumClassLabel } from '@/features/premium/premiumClassLabel';
import { useShowClassRows } from '@/hooks/queries/useShowClassRows';
import { useShowTrials } from '@/hooks/queries/useShowTrials';
import type { ShowJudgeAssignment } from '@/types/judge-types';

/** A class as the premium draft lists it; its printed label comes from these facts alone. */
export interface DraftClass {
  id: string;
  trialId: string;
  element: string;
  level: string;
  section: string | null;
  name: string | null;
  cancelled: boolean;
}

export interface ClassJudge {
  /** Empty when this device does not know the name yet. */
  name: string;
  classes: DraftClass[];
}

interface ClassJudgeRow {
  id?: unknown;
  trial_id?: unknown;
  name?: string | null;
  element?: string | null;
  level?: string | null;
  section?: string | null;
  status?: string | null;
  deleted_at?: string | null;
  judge_assignments?: unknown;
}

/**
 * Who judges the show's classes, from the same replica-first class rows Reports and Overview read,
 * so a judge picked a moment ago is here at once, online and offline (MYK9-3721). The show's own
 * judge list comes from `judge_assignments`, which a class pick only reaches on the next sync.
 *
 * `classes` and `judges` are `null` when the classes are not known (still loading, or the read
 * failed).
 * `loading` stays true until rows cached from an earlier visit have been read again.
 */
export function useClassJudges(showId: string | undefined): {
  classes: readonly DraftClass[] | null;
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

  const read = useMemo(() => {
    // A failed re-read keeps the old rows; reading those would state yesterday's as today's.
    if (!trials.isSuccess || !classes.isSuccess || classes.isPlaceholderData) return null;
    const list: DraftClass[] = [];
    const byJudge = new Map<string, ClassJudge>();
    for (const row of (classes.data ?? []) as ClassJudgeRow[]) {
      if (row.deleted_at) continue;
      const cls: DraftClass = {
        id: String(row.id),
        trialId: String(row.trial_id),
        element: row.element ?? '',
        level: row.level ?? '',
        section: row.section === '-' ? null : (row.section ?? null),
        name: row.name ?? null,
        cancelled: row.status === 'cancelled',
      };
      list.push(cls);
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
      const judge = byJudge.get(confirmed.person_id) ?? { name, classes: [] };
      judge.name ||= name;
      judge.classes.push(cls);
      byJudge.set(confirmed.person_id, judge);
    }
    return { classes: list, judges: byJudge };
  }, [trials.isSuccess, classes.isSuccess, classes.isPlaceholderData, classes.data]);

  const unsettled = (query: { isFetching?: boolean; isFetchedAfterMount?: boolean }) =>
    Boolean(query.isFetching) && !query.isFetchedAfterMount;
  return {
    classes: read?.classes ?? null,
    judges: read?.judges ?? null,
    loading: Boolean(showId) && (unsettled(trials) || unsettled(classes)),
  };
}

/** How many classes each judge has (MYK9-3661). `null`, not zero, while the classes are unknown. */
export function judgeClassCounts(
  classJudges: ReadonlyMap<string, ClassJudge> | null
): ReadonlyMap<string, number> | null {
  return classJudges && new Map([...classJudges].map(([id, judge]) => [id, judge.classes.length]));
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
    .filter(([judgeId]) => !listed.has(judgeId))
    .map(([judgeId, judge]) => ({
      judgeId,
      judgeName: judge.name || 'Unknown Judge',
      assignedDate: '',
      assignedClasses: judge.classes.map(cls => cls.id),
      hasShowLevelAssignment: false,
    }));
  return [
    ...assigned.map(judge => {
      const own = classJudges.get(judge.judgeId);
      if (!own) return judge;
      return {
        ...judge,
        judgeName:
          hasDisplayableJudgeName(judge.judgeName) || !own.name ? judge.judgeName : own.name,
        assignedClasses: [
          ...new Set([...(judge.assignedClasses ?? []), ...own.classes.map(cls => cls.id)]),
        ],
      };
    }),
    ...fromClasses,
  ];
}

/**
 * One trial's judges for the offline premium draft, by the server's rule (`premiumTrialJudges`):
 * a judge with classes is printed on those trials with those classes, and a judge on the show
 * with no class anywhere is printed on every trial.
 */
export function draftTrialJudges(
  assigned: readonly ShowJudgeAssignment[],
  classJudges: ReadonlyMap<string, ClassJudge> | null,
  trialId: string,
  liveTrialIds: ReadonlySet<string>
): ShowJudgeAssignment[] {
  if (!classJudges) return [...assigned];
  return withClassJudges(assigned, classJudges)
    .filter(judge => hasDisplayableJudgeName(judge.judgeName))
    .flatMap(judge => {
      const picks = (classJudges.get(judge.judgeId)?.classes ?? []).filter(cls =>
        liveTrialIds.has(cls.trialId)
      );
      if (picks.length > 0) {
        const here = picks.filter(cls => cls.trialId === trialId && !cls.cancelled);
        if (here.length === 0) return [];
        return [{ ...judge, classLabels: [...new Set(here.map(formatPremiumClassLabel))] }];
      }
      // A class-only row whose class now has another judge is gone at the next sync.
      return judge.hasShowLevelAssignment || !judge.assignedClasses?.length ? [judge] : [];
    });
}
