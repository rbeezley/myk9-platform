/**
 * Pinned copy strings for the My Shows page legibility remediation
 * (exhibitor-my-shows-legibility). Centralized so tests can assert exact
 * wording and so the same string is never duplicated inline across
 * `index.tsx` and other My Shows modules.
 *
 * @module MyEntriesPage/modules/myShowsCopy
 */

import { formatArmbandDisplay, UNASSIGNED_ARMBAND_DISPLAY } from '@/utils/armbandUtils';

/** Summary card label for the current (non-past accepted+pending) count. */
export const CURRENT_ENTRIES_LABEL = 'Current entries';

/** Sub-label clarifying the summary card's scope, distinct from "All entries". */
export const CURRENT_ENTRIES_QUALIFIER = 'Upcoming + in review';

/** Entries-section eyebrow label — the all-time, all-status count. */
export const ALL_ENTRIES_LABEL = 'Class entries';

export const CLASS_NOT_PUBLISHED_LABEL = 'Class not published yet';
export const CLASS_DETAILS_UNAVAILABLE_LABEL = 'Class details unavailable';

/** One-line note distinguishing the "All entries" scope from "Current entries". */
export const ALL_ENTRIES_SCOPE_NOTE = 'Includes past shows';

/**
 * Offline-first, non-blaming load-failure copy. Replaces "Failed to load your
 * entries. Please check your connection." — the product principle is that
 * offline is normal, not a user error to diagnose.
 */
export const ENTRIES_LOAD_ERROR =
  "We couldn't refresh your entries just now. Your saved information is still here — try again in a moment.";

/**
 * One-line reassurance shown beneath a `MyShowDogCard`'s class rows while an
 * entry's status is "Pending Secretary Approval" — calms the "did this vanish
 * into a void?" anxiety before the exhibitor expands details.
 */
export const OFFLINE_CHECK_IN =
  'You are offline, so this check-in was not saved. Try again with a connection, or check in with the secretary.';
export const PENDING_REVIEW_REASSURANCE = 'The show secretary is reviewing this entry.';

/**
 * On a class row the secretary waitlisted, with nothing paid (MYK9-3287). The
 * entry keeps its place and awaits a decision (MYK9-2846). It sits on the row
 * it speaks for, so it can never read as covering a sibling class that owes,
 * and it promises neither acceptance nor a spot.
 */
export const WAITLIST_NOTHING_DUE = 'Nothing due unless it is accepted';

/** The dog card's armband line: the number, or what is still to come. */
export function armbandLabel(armband: string | undefined): string {
  const display = formatArmbandDisplay(armband);
  return display === UNASSIGNED_ARMBAND_DISPLAY ? 'Armband not assigned yet' : `Armband ${display}`;
}
