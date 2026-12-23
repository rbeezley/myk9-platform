import { getJudgeNameById } from '@/utils/buildAssignedJudges';

export function resolveJudgeDisplay(
  judgeId: string | undefined,
  judgeName: string | undefined,
  assignedJudges: ReadonlyArray<{ judgeId: string; judgeName: string }>
): string | undefined {
  // A legacy 'TBD' id is unset like an empty one (MYK9-1850): show the placeholder.
  if (!judgeId || judgeId === 'TBD') return undefined;
  return getJudgeNameById(assignedJudges, judgeId) ?? judgeName;
}
