import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';
import { parseHandlerKey } from '@/types/show-registration-types';

/**
 * MYK9-2860: a dog taken off Step 1 must leave nothing behind. Its class picks, handler
 * answers and "decide at the show" answers are dropped with it, so a deselected dog can
 * never be submitted, billed, or carry a different owner's dog onto this entry form.
 */
export function pruneClassSelections(
  selections: ClassSelectionData[],
  selectedDogIds: ReadonlySet<string>
): ClassSelectionData[] {
  return selections.every(s => selectedDogIds.has(s.dogId))
    ? selections
    : selections.filter(s => selectedDogIds.has(s.dogId));
}

export function pruneHandlerAssignments(
  assignments: Record<string, HandlerInfo>,
  selectedDogIds: ReadonlySet<string>
): Record<string, HandlerInfo> {
  const keys = Object.keys(assignments);
  const kept = keys.filter(key => selectedDogIds.has(parseHandlerKey(key).dogId));
  if (kept.length === keys.length) return assignments;
  return Object.fromEntries(kept.map(key => [key, assignments[key]!]));
}

/** Deferred pair keys look like `dogA+dogB>subjectDog` (`handlerPairKey`). */
export function pruneDeferredPairKeys(
  keys: string[],
  selectedDogIds: ReadonlySet<string>
): string[] {
  const kept = keys.filter(key => key.split(/[+>]/).every(dogId => selectedDogIds.has(dogId)));
  return kept.length === keys.length ? keys : kept;
}
