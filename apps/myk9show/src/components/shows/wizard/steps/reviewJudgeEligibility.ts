import { resolveConfiguredRegistryId } from '@/features/registries';
import type { User } from '@/types/user-types';
import { judgeIdsQualifiedForShow, type WizardClassItem } from './ClassSelectionStep.helpers';

export interface ReviewJudgeEligibilityInput {
  judgeIds: readonly string[];
  trials: ReadonlyArray<{ classes: ReadonlyArray<Pick<WizardClassItem, 'judgeId'>> }>;
  people: readonly User[];
  organization: string | null | undefined;
  /** The people read is still on its way: nothing is judged yet. */
  loading: boolean;
  /** The people read failed, so an empty list is not an answer still coming. */
  failed: boolean;
}

export interface ReviewJudgeEligibility {
  registry: string;
  /** Read, and holding no active qualification for the registry. */
  unqualifiedIds: string[];
  /** Not in the people list, so their credentials could not be read. Never called missing. */
  uncheckedIds: string[];
  /** Classes assigned to an unqualified judge. */
  classCount: number;
}

/**
 * MYK9-3904: a cloned show carries the source show's judges, including ones whose credentials
 * have lapsed since. Step 3 will not offer them (MYK9-1580); Review says so by the same rule.
 * Null when there is nothing to say.
 */
export function reviewJudgeEligibility({
  judgeIds,
  trials,
  people,
  organization,
  loading,
  failed,
}: ReviewJudgeEligibilityInput): ReviewJudgeEligibility | null {
  const registry = resolveConfiguredRegistryId(organization);
  if (!registry || loading || (people.length === 0 && !failed)) return null;

  const classJudgeIds = trials.flatMap(trial =>
    trial.classes.flatMap(cls => (cls.judgeId ? [cls.judgeId] : []))
  );
  const allIds = [...new Set([...judgeIds, ...classJudgeIds])];
  const uncheckedIds = allIds.filter(id => !people.some(person => person.id === id));
  const qualified = new Set(judgeIdsQualifiedForShow(allIds, people, organization));
  const unqualifiedIds = allIds.filter(id => !qualified.has(id) && !uncheckedIds.includes(id));
  if (unqualifiedIds.length === 0 && uncheckedIds.length === 0) return null;

  return {
    registry,
    unqualifiedIds,
    uncheckedIds,
    classCount: classJudgeIds.filter(id => unqualifiedIds.includes(id)).length,
  };
}
