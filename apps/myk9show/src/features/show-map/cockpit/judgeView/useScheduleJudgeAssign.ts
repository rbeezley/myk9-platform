import { useCallback, useEffect, useRef } from 'react';

import { useBulkJudgeAssignment } from '@/components/classes/useBulkJudgeAssignment';
import type { AssignedJudgeName } from '@/services/database/judges';

import { judgeLockReason } from '../focusedClassJudgeModel';
import type { SecretaryCockpitClass } from '../secretaryCockpitTypes';

/**
 * The panel's lock rule (MYK9-1323) read from the class row itself, so it holds for a class the
 * current filter hides too: a toast's "Retry failed" can run after the schedule has moved on.
 */
export type JudgeLockClass = Pick<
  SecretaryCockpitClass,
  'id' | 'lifecycle' | 'scoredCount' | 'entryCount' | 'actualStart'
>;

export function isJudgeLocked(cls: Omit<JudgeLockClass, 'id'>): boolean {
  const scored = cls.scoredCount ?? null;
  return (
    judgeLockReason({
      lifecycle: { evidence: cls.lifecycle ? 'recorded' : 'unknown', value: cls.lifecycle ?? null },
      progress: {
        evidence: scored === null ? 'unknown' : 'recorded',
        value: scored === null ? null : { completed: scored, total: cls.entryCount ?? scored },
      },
      actualStart: { evidence: 'recorded', value: cls.actualStart ?? null },
    }) !== null
  );
}

/** Bulk Assign judge over the schedule's classes, for either grouping (MYK9-1324, MYK9-3662). */
export function useScheduleJudgeAssign(
  showId: string,
  classes: readonly JudgeLockClass[],
  judgeNamesFor: (judgeId: string) => AssignedJudgeName | undefined
) {
  // Read through a ref: a retry fires after later renders and must see the class as it is now.
  const lockedById = useRef(new Map<string, boolean>());
  useEffect(() => {
    lockedById.current = new Map(classes.map(cls => [cls.id, isJudgeLocked(cls)]));
  });
  // Once the caller is gone nothing keeps the locks current, so a late retry writes nothing.
  useEffect(() => () => void (lockedById.current = new Map()), []);
  const isLockedNow = useCallback((classId: string) => lockedById.current.get(classId) ?? true, []);
  return useBulkJudgeAssignment(showId, judgeNamesFor, isLockedNow);
}

export type ScheduleJudgeAssign = ReturnType<typeof useScheduleJudgeAssign>;
