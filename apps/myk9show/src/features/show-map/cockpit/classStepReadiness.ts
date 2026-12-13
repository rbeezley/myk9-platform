import { isClassConfirmedEmpty } from '../showMapStatus';
import { PRINT_BUNDLE_ID, type ClassStep } from './classStepBarModel';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';

/**
 * What the Show Desk class checklist may say about a class's state beyond its own steps
 * (MYK9-2982). Both lines were once guessed at and dropped (MYK9-2964, two Codex rounds); each
 * now needs positive evidence, and unknown evidence says nothing.
 */
export type ClassReadinessFacts = Pick<
  SecretaryCockpitClass,
  | 'lifecycle'
  | 'entryCount'
  | 'scoredCount'
  | 'runListCount'
  | 'entries'
  | 'entriesHidden'
  | 'entriesHeld'
  | 'entriesFiltered'
  | 'actualStart'
  | 'actualFinish'
  | 'wrapUpStatus'
  | 'resultsReleasedAt'
  | 'judgeSignedOffAt'
>;

/**
 * Positive evidence that the class has not begun: the lifecycle says not started, the counts were
 * read and nothing is scored, and no start, finish, wrap-up, release or sign-off is recorded. An
 * unread lifecycle or count is never "not begun". A class stored with no status is Scheduled
 * everywhere in the app (the replica and Show Desk both default it), so it reads not-started here
 * too; one rule, one place.
 */
export function hasClassNotBegun(facts: ClassReadinessFacts): boolean {
  return (
    facts.lifecycle === 'not-started' &&
    typeof facts.entryCount === 'number' &&
    facts.entryCount > 0 &&
    // Pending, held and pulled dogs sit on the run list but not in the expected count, so the two
    // must agree: otherwise a dog is waiting on acceptance or off the paper.
    facts.runListCount === facts.entryCount &&
    // The rows must be read in full, and none in the ring: a dog being timed starts before the
    // class is marked started.
    facts.entries !== undefined &&
    !facts.entriesHidden &&
    !facts.entries.some(entry => entry.state === 'in-ring') &&
    facts.scoredCount === 0 &&
    !facts.actualStart &&
    !facts.actualFinish &&
    !facts.wrapUpStatus &&
    !facts.resultsReleasedAt &&
    !facts.judgeSignedOffAt
  );
}

/**
 * Paperwork is printed (the Print paperwork step reads Done, the same state the bar shows), the
 * class has not begun, and the class is not known to be empty.
 */
export function isClassReadyForShowDay(
  steps: readonly ClassStep[],
  facts: ClassReadinessFacts
): boolean {
  const paperwork = steps.find(step => step.id === PRINT_BUNDLE_ID);
  // A dog held for a registration number is off the printed run list, so the paper is not the
  // whole class until it is released.
  return paperwork?.state === 'done' && hasClassNotBegun(facts) && !facts.entriesHeld;
}

export const NO_ENTRIES_DETAIL = 'No entries in this class yet';

/**
 * Where to fix a Print paperwork step with nothing to print: the class has no entries at all.
 * Only `isClassConfirmedEmpty` counts, so pending entries (run list) and unread counts never
 * trigger it.
 */
export function noEntriesFix(
  step: ClassStep,
  facts: Pick<ClassReadinessFacts, 'entryCount' | 'runListCount' | 'entriesFiltered'>
): boolean {
  // Entries moved out or not accepted are in the tree but never counted: the class is not "empty".
  return (
    step.id === PRINT_BUNDLE_ID &&
    !step.opensRecords &&
    isClassConfirmedEmpty(facts) &&
    !facts.entriesFiltered
  );
}
