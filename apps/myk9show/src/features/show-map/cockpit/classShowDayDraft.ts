import { CLASS_STATUS, type ClassStatusValue } from '@myk9/core';

import type { CockpitLifecycle, SecretaryCockpitClass } from './secretaryCockpitTypes';

/**
 * MYK9-2805: what the secretary has changed in Edit class's Show day section and not yet saved.
 * Edit class saves one way: nothing here is written until Save Changes, through the same write
 * paths each control used when it saved on its own. An absent field is untouched.
 */
export interface ClassShowDayDraft {
  status?: ClassStatusValue | undefined;
  /** The picker's value: a judge id, or 'TBD' for none. */
  judgeId?: string | undefined;
  /** Every class the (new) judge has: true is paper. */
  judgeOnPaper?: boolean | undefined;
  /** This class only: true is paper. */
  classOnPaper?: boolean | undefined;
  expectedStart?: { kind: 'set'; clockTime: string } | { kind: 'revert' } | undefined;
  /** A steward picked for a ring job, written when the dialog saves. `key` names the chip. */
  stewardAdds: StewardAdd[];
  /** Saved assignments to take off the class. */
  stewardRemoves: string[];
}

export interface StewardAdd {
  key: string;
  volunteerId: string;
  roleName: string;
}

export const EMPTY_SHOW_DAY_DRAFT: ClassShowDayDraft = { stewardAdds: [], stewardRemoves: [] };

export function isShowDayDirty(draft: ClassShowDayDraft): boolean {
  return (
    draft.status !== undefined ||
    draft.judgeId !== undefined ||
    draft.judgeOnPaper !== undefined ||
    draft.classOnPaper !== undefined ||
    draft.expectedStart !== undefined ||
    draft.stewardAdds.length > 0 ||
    draft.stewardRemoves.length > 0
  );
}

/** The stored status of a class in the status the write takes. */
export function statusOfLifecycle(
  lifecycle: CockpitLifecycle | null | undefined
): ClassStatusValue | null {
  switch (lifecycle) {
    case 'not-started':
      return CLASS_STATUS.SCHEDULED;
    case 'in-progress':
      return CLASS_STATUS.IN_PROGRESS;
    case 'complete':
      return CLASS_STATUS.COMPLETED;
    case 'cancelled':
      return CLASS_STATUS.CANCELLED;
    default:
      return null;
  }
}

/** The lifecycle a status shows as, so the Status field reads the draft in the stored words. */
export function lifecycleOfStatus(status: ClassStatusValue): CockpitLifecycle {
  switch (status) {
    case CLASS_STATUS.IN_PROGRESS:
      return 'in-progress';
    case CLASS_STATUS.COMPLETED:
      return 'complete';
    case CLASS_STATUS.CANCELLED:
      return 'cancelled';
    default:
      return 'not-started';
  }
}

/**
 * The show's classes as they will be once the drafted judge is saved: the focused class carries
 * the new judge, so the judge's scoring choice reaches the classes that judge will have.
 */
export function classesWithDraftJudge(
  classes: readonly SecretaryCockpitClass[],
  classId: string,
  judgeId: string | null
): SecretaryCockpitClass[] {
  return classes.map(cls => (cls.id === classId ? { ...cls, judgeId } : cls));
}

/**
 * Where each class ends up scored once the draft is saved: the judge's choice for each of their
 * classes, then this class's own pick over it (true is paper). One map, so the two picks never
 * race and a retry after a failure writes the same result.
 */
export function resolveScoring({
  judgeTargets,
  judgeOnPaper,
  classId,
  classOnPaper,
}: {
  judgeTargets: readonly string[];
  judgeOnPaper: boolean | undefined;
  classId: string;
  classOnPaper: boolean | undefined;
}): Map<string, boolean> {
  const result = new Map<string, boolean>();
  if (judgeOnPaper !== undefined) for (const id of judgeTargets) result.set(id, judgeOnPaper);
  if (classOnPaper !== undefined) result.set(classId, classOnPaper);
  return result;
}
