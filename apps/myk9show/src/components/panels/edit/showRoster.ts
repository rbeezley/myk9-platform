/**
 * Who Edit show lists as on the show: the form's own judge list, plus anyone who has a class
 * (MYK9-3698). The Assign judges panel writes class judges while Edit show is open underneath, so
 * those are read from the classes here and never written into the form, which saves only the
 * list the secretary edits.
 */
import type { ListedJudge } from '@/features/judges/listedJudges';
import type { ShowJudgeAssignment } from '@/types/judge-types';

export function withClassJudges(
  assigned: ShowJudgeAssignment[],
  classCounts: ReadonlyMap<string, number> | null,
  judges: readonly ListedJudge[]
): ShowJudgeAssignment[] {
  if (!classCounts) return assigned;
  const listed = new Set(assigned.map(judge => judge.judgeId));
  const fromClasses = judges
    .filter(judge => classCounts.has(judge.id) && !listed.has(judge.id))
    .map(judge => ({
      judgeId: judge.id,
      judgeName: judge.name,
      assignedDate: '',
      hasShowLevelAssignment: false,
    }));
  return fromClasses.length > 0 ? [...assigned, ...fromClasses] : assigned;
}
