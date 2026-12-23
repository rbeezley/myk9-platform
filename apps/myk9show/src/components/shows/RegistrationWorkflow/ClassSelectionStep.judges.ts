/** MYK9-3430: the class step's chips and copy results, handed to the shared judge rule. */
import {
  changedJudgeNotes,
  placeJudges,
  type ClassJudgeState,
  type JudgePlacement,
} from '@/features/_shared/judgePlacement';
import type { ElementGroup } from './ClassSelectionStep.types';
import type { ClassCopyResult } from './useClassCopy';

export function placeTrialJudges(
  groupsByTrial: ReadonlyMap<string, readonly ElementGroup[]>,
  judgeOf: (classId: string) => ClassJudgeState
): Map<string, JudgePlacement> {
  return new Map(
    [...groupsByTrial].map(([trialId, groups]) => [
      trialId,
      placeJudges(
        // A cancelled class has no judge to name, and must not break "all classes".
        groups
          .map(group => ({
            element: group.element,
            classIds: group.levels.filter(l => !l.isCancelled).map(l => l.classId),
          }))
          .filter(group => group.classIds.length > 0),
        judgeOf
      ),
    ])
  );
}

export function copiedJudgeNotes(
  result: ClassCopyResult | null,
  judgeOf: (classId: string) => ClassJudgeState,
  trialName: (trialId: string) => string
): string[] {
  if (!result) return [];
  return changedJudgeNotes(
    result.added.map(added => ({
      sourceClassId: added.sourceClassId,
      classId: added.classId,
      where: `${added.label} in ${trialName(added.trialId)}`,
    })),
    judgeOf
  );
}
