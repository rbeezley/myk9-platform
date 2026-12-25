/**
 * MYK9-1009: the order the result catalog lists classes in.
 *
 * AKC Scent Work Regulations Ch.3 §37: all Container classes (Novice A, Novice B,
 * Advanced, Excellent, then Master, in that order), all Interior classes (same
 * order), all Exterior, all Buried, all Handler Discrimination (same order),
 * followed by the Detective Class -- regardless of run order. Within the show,
 * trials come in date then trial-number order. `trial_number` can hold a name,
 * so same-day trials without a real number keep the order they arrive in.
 *
 * UKC and ASCA shows use the same shape with their own registry's lists
 * (MYK9-3515). Element order is the registry's element list and level order is
 * `levelProgressionRank`, so no second table exists. Anything unknown sorts
 * last, and ties keep their input order.
 */
import { levelProgressionRank } from '@/features/premium/pdf/bodies/classOrder';
import { getScentWorkSport } from '@/features/registries/scentWork';
import { parseExplicitTrialNumber } from '@/pages/secretary/ReportsPage/dayTrialNumber';
import type { RegistryId } from '@/features/registries';
import { isValidSection } from './reportUtils';

interface OrderableClass {
  trialId: string;
  element: string;
  level: string;
  section?: string | null | undefined;
}

interface OrderableTrial {
  id: string;
  date: string;
  trialNumber: string;
}

const UNKNOWN_RANK = Number.MAX_SAFE_INTEGER;

function elementRank(element: string, registryId: RegistryId): number {
  const name = element.trim().toLowerCase();
  const index = getScentWorkSport(registryId).elements.findIndex(
    item => item.label.toLowerCase() === name || item.gridLabel?.toLowerCase() === name
  );
  return index === -1 ? UNKNOWN_RANK : index;
}

function trialOrder(trials: readonly OrderableTrial[]): Map<string, number> {
  const sorted = [...trials].sort((a, b) => {
    const aNumber = parseExplicitTrialNumber(a.trialNumber);
    const bNumber = parseExplicitTrialNumber(b.trialNumber);
    const numberDiff = aNumber && bNumber ? aNumber - bNumber : 0;
    return a.date.localeCompare(b.date) || numberDiff;
  });
  return new Map(sorted.map((trial, index) => [trial.id, index]));
}

/** The classes in catalog order. Pure: returns a new array. */
export function sortClassesForCatalog<T extends OrderableClass>(
  classes: readonly T[],
  trials: readonly OrderableTrial[],
  registryId: RegistryId
): T[] {
  const trialRank = trialOrder(trials);
  return classes
    .map((cls, index) => ({ cls, index }))
    .sort((a, b) => {
      const trialDiff =
        (trialRank.get(a.cls.trialId) ?? UNKNOWN_RANK) -
        (trialRank.get(b.cls.trialId) ?? UNKNOWN_RANK);
      if (trialDiff !== 0) return trialDiff;
      const elementDiff =
        elementRank(a.cls.element, registryId) - elementRank(b.cls.element, registryId);
      if (elementDiff !== 0) return elementDiff;
      const levelDiff =
        levelProgressionRank(a.cls.level, registryId) -
        levelProgressionRank(b.cls.level, registryId);
      if (levelDiff !== 0) return levelDiff;
      // Novice A before Novice B; a class with no section sorts before a lettered one.
      const aSection = isValidSection(a.cls.section) ? a.cls.section!.trim() : '';
      const bSection = isValidSection(b.cls.section) ? b.cls.section!.trim() : '';
      return aSection.localeCompare(bSection) || a.index - b.index;
    })
    .map(item => item.cls);
}
