import { judgeDisplayName } from '@/features/judges/qualifiedJudges';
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
  /** The last people read failed or came back short: saved credentials may be out of date. */
  failed: boolean;
}

export interface ReviewJudgeEligibility {
  registry: string;
  /** Read, and holding no active qualification for the registry. */
  unqualifiedIds: string[];
  /** Credentials could not be read (no record, or only a possibly stale one). */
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
  const uncheckedIds = allIds.filter(id => failed || !people.some(person => person.id === id));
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

/**
 * The draft's judge names, preferring the loaded person: a clone made before people loaded
 * holds "Unknown Judge" for a source assignment with no name.
 */
export function withLoadedJudgeNames(
  judgeDetails: Record<string, { name: string } | undefined>,
  people: readonly User[]
): Record<string, { name: string } | undefined> {
  const names = { ...judgeDetails };
  for (const person of people) {
    if (person.id in names) names[person.id] = { name: judgeDisplayName(person) };
  }
  return names;
}
