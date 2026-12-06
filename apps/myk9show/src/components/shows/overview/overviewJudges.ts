import type { ShowJudgeAssignment } from '@/types/judge-types';

const UNRESOLVED_JUDGE_NAMES = new Set(['?', 'tbd', 'unknown judge']);

export function hasDisplayableJudgeName(judgeName: string | null | undefined): judgeName is string {
  const normalized = judgeName?.trim();
  return !!normalized && !UNRESOLVED_JUDGE_NAMES.has(normalized.toLowerCase());
}

export function getDisplayableJudges(
  judges: readonly ShowJudgeAssignment[] | null | undefined
): ShowJudgeAssignment[] {
  return (judges ?? [])
    .map(judge => ({ ...judge, judgeName: judge.judgeName?.trim() ?? '' }))
    .filter(judge => hasDisplayableJudgeName(judge.judgeName));
}

/**
 * Fallback judge list for the show overview, grouped by each class's `judgeName`.
 *
 * `judgeName` on a class is derived from its confirmed judge_assignments row
 * (rowToClass / mapDatabaseToClass); `classes.judge_name` was dropped (MYK9-479),
 * so this can no longer name a judge who is not actually assigned to the class.
 */
export function buildJudgesFromClasses(
  classes: readonly { id: string; judgeName?: string | null }[]
): ShowJudgeAssignment[] {
  const judgeMap = new Map<string, ShowJudgeAssignment>();

  for (const cls of classes) {
    const judgeName = cls.judgeName?.trim();
    if (!hasDisplayableJudgeName(judgeName)) continue;

    const existing = judgeMap.get(judgeName);
    if (existing) {
      existing.assignedClasses = [...(existing.assignedClasses ?? []), cls.id];
    } else {
      judgeMap.set(judgeName, {
        judgeId: judgeName,
        judgeName,
        assignedDate: '',
        assignedClasses: [cls.id],
      });
    }
  }

  return Array.from(judgeMap.values());
}

/**
 * Carries each class's judge onto the matching judge's `assignedClasses`. A judge named only by
 * the show roster has no class ids, which made every trial read as having no judge (MYK9-2825).
 */
function withClassAssignments(
  judges: readonly ShowJudgeAssignment[],
  classes: readonly { id: string; judgeName?: string | null; judgeId?: string | null | undefined }[]
): ShowJudgeAssignment[] {
  return judges.map(judge => {
    const name = judge.judgeName.trim();
    // A class that carries a judge id belongs to that judge alone, so two judges who share a
    // name never take each other's classes. Name matches only classes with no id to compare.
    const fromClasses = classes
      .filter(cls =>
        cls.judgeId ? cls.judgeId === judge.judgeId : !!name && cls.judgeName?.trim() === name
      )
      .map(cls => cls.id);
    if (fromClasses.length === 0) return judge;
    return {
      ...judge,
      assignedClasses: Array.from(new Set([...(judge.assignedClasses ?? []), ...fromClasses])),
    };
  });
}

export function resolveOverviewJudges(
  assignedJudges: readonly ShowJudgeAssignment[] | null | undefined,
  classes: readonly { id: string; judgeName?: string | null; judgeId?: string | null | undefined }[]
): ShowJudgeAssignment[] {
  const displayableAssignedJudges = getDisplayableJudges(assignedJudges);
  return displayableAssignedJudges.length > 0
    ? withClassAssignments(displayableAssignedJudges, classes)
    : buildJudgesFromClasses(classes);
}

export function resolveOverviewJudgesWithRoster(
  assignedJudges: readonly ShowJudgeAssignment[] | null | undefined,
  rosterJudges: readonly { id: string; name: string }[] | null | undefined,
  classes: readonly { id: string; judgeName?: string | null; judgeId?: string | null | undefined }[]
): ShowJudgeAssignment[] {
  const rosterNameById = new Map((rosterJudges ?? []).map(judge => [judge.id, judge.name]));
  const assignedById = new Set((assignedJudges ?? []).map(judge => judge.judgeId));
  const enrichedAssignments = (assignedJudges ?? []).map(judge => ({
    ...judge,
    judgeName: hasDisplayableJudgeName(judge.judgeName)
      ? judge.judgeName
      : (rosterNameById.get(judge.judgeId) ?? judge.judgeName),
  }));
  const rosterAssignments: ShowJudgeAssignment[] = (rosterJudges ?? [])
    .filter(judge => !assignedById.has(judge.id))
    .map(judge => ({
      judgeId: judge.id,
      judgeName: judge.name,
      assignedDate: '',
      assignedClasses: [],
    }));

  return resolveOverviewJudges([...enrichedAssignments, ...rosterAssignments], classes);
}
