import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { ClassSelectionData } from '@/types/show-registration-types';

export interface EntrySubmissionOutcomeSummary {
  createdCount: number;
  waitlistedCount: number;
  deniedCount: number;
  overrideCount: number;
}

export function summarizeEntrySubmissionOutcomes(
  outcomes: EntrySubmissionOutcome[] | undefined
): EntrySubmissionOutcomeSummary {
  return (outcomes ?? []).reduce<EntrySubmissionOutcomeSummary>(
    (summary, outcome) => ({
      createdCount: summary.createdCount + (outcome.outcome === 'created' ? 1 : 0),
      waitlistedCount: summary.waitlistedCount + (outcome.outcome === 'waitlisted' ? 1 : 0),
      deniedCount: summary.deniedCount + (outcome.outcome === 'denied' ? 1 : 0),
      overrideCount: summary.overrideCount + (outcome.capacityOverride ? 1 : 0),
    }),
    { createdCount: 0, waitlistedCount: 0, deniedCount: 0, overrideCount: 0 }
  );
}

/**
 * `denial_reason` strings written by `public.evaluate_entry_capacity`. This is a MATCH
 * KEY, not copy: it mirrors the SQL (supabase/migrations/20261005031700_myk9_1012_hold_spots_at_pay.sql)
 * byte for byte, so it must not be reworded to the waitlist vocabulary.
 */
const CROSS_EXHIBITOR_WAITLIST_REASON =
  'dog already on this class wait list for a different exhibitor';
/** MYK9-3059: the show's waitlist size or closing time (evaluate_entry_capacity). */
export const WAITLIST_FULL_DENIAL_REASON = 'wait list is full';
export const WAITLIST_CLOSED_DENIAL_REASON = 'wait list has closed';
/** MYK9-3666: this app's own reasons, for a class staff asked to waitlist that was not. */
export const WAITLIST_SECRETARY_ONLY_REASON = 'desk waitlist needs a show secretary';
export const ALREADY_WAITLISTED_REASON = 'dog already holds a waitlist spot from an account';
export const NOT_WAITLISTED_REASON = 'desk waitlist join failed';
/** MYK9-3670: no answer came back, so the spot may or may not have been saved. */
export const WAITLIST_UNCONFIRMED_REASON = 'desk waitlist join unconfirmed';
/** MYK9-980: the server's copy of the class step's re-entry rule (MYK9-982). */
const WITHDRAWN_FROM_CLASS_DENIAL_REASON = 'dog was withdrawn or pulled from this class';

/** MYK9-3749: declined or moved out, which only the secretary can undo. */
const DECLINED_DENIAL_REASON = 'dog entry in this class was declined';
export const MOVED_DENIAL_REASON = 'dog was moved out of this class';
/** MYK9-3795: an entered dog is never put on the same class's wait list as well. */
export const ALREADY_ENTERED_DENIAL_REASON = 'dog is already entered in this class';

/** The sentence after "Dog — Class:" for a denied selection. */
export function getEntrySubmissionDenialMessage(outcome: EntrySubmissionOutcome): string {
  if (outcome.denialReason === CROSS_EXHIBITOR_WAITLIST_REASON) {
    return 'already has an active waitlist spot for another exhibitor.';
  }
  if (outcome.denialReason === WITHDRAWN_FROM_CLASS_DENIAL_REASON) {
    return 'was withdrawn or pulled from this class, so it cannot be entered online again. The show secretary can add it.';
  }

  if (outcome.denialReason === DECLINED_DENIAL_REASON) {
    return 'cannot be entered in this class online again. The show secretary can add it.';
  }
  if (outcome.denialReason === MOVED_DENIAL_REASON) {
    return 'was moved out of this class, so it cannot be entered in it again. Only Move back returns it.';
  }

  if (outcome.denialReason === ALREADY_ENTERED_DENIAL_REASON) {
    return 'is already entered in this class, so it was not added to the waitlist.';
  }

  if (outcome.denialReason === WAITLIST_FULL_DENIAL_REASON) {
    return 'could not join the waitlist because the waitlist is full.';
  }
  if (outcome.denialReason === WAITLIST_CLOSED_DENIAL_REASON) {
    return 'could not join the waitlist because the waitlist has closed.';
  }
  if (outcome.denialReason === WAITLIST_SECRETARY_ONLY_REASON) {
    return 'was not added to the waitlist. Only a show secretary can add it.';
  }
  if (outcome.denialReason === ALREADY_WAITLISTED_REASON) {
    return 'is already on the waitlist from an online request, so no spot was added.';
  }
  if (outcome.denialReason === NOT_WAITLISTED_REASON) {
    return 'was not added to the waitlist. Use Add entry to try again.';
  }

  if (outcome.denialReason === WAITLIST_UNCONFIRMED_REASON) {
    return 'may or may not be on the waitlist, because no answer came back. Check the Waitlist tab.';
  }

  return 'could not be entered because the class is full.';
}

export function countUnconfirmedWaitlistOutcomes(
  outcomes: EntrySubmissionOutcome[] | undefined
): number {
  return (outcomes ?? []).filter(o => o.denialReason === WAITLIST_UNCONFIRMED_REASON).length;
}

export function hasCreatedEntryOutcome(outcomes: EntrySubmissionOutcome[] | undefined): boolean {
  return !outcomes?.length || outcomes.some(outcome => outcome.outcome === 'created');
}

export function getCreatedOutcomeTotalFees(
  outcomes: EntrySubmissionOutcome[] | undefined,
  legacyTotalFees: number
): number {
  if (!outcomes?.length) return legacyTotalFees;
  return outcomes
    .filter(outcome => outcome.outcome === 'created')
    .reduce((total, outcome) => total + outcome.feeCents / 100, 0);
}

export function filterClassSelectionsToCreatedOutcomes(
  selections: ClassSelectionData[],
  outcomes: EntrySubmissionOutcome[] | undefined
): ClassSelectionData[] {
  if (!outcomes?.length) return selections;

  const createdSelections = new Set(
    outcomes
      .filter(outcome => outcome.outcome === 'created')
      .map(outcome => `${outcome.dogId}:${outcome.classId}`)
  );

  return selections.flatMap(selection => {
    const selectedClasses = selection.selectedClasses.filter(selectedClass =>
      createdSelections.has(`${selection.dogId}:${selectedClass.classId}`)
    );
    return selectedClasses.length > 0 ? [{ ...selection, selectedClasses }] : [];
  });
}
