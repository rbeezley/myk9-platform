/**
 * MYK9-2674: which class row owns a refund.
 *
 * A refund on a class the dog no longer runs (withdrawn, scratched, or pulled
 * on the day) prints on that class's own row and is left out of the dog-level
 * footer, which would otherwise sit under a live sibling. ONE predicate serves
 * both sides: the row note (`refundNotesByClass`) and the dog-total exclusion
 * (`groupEntriesByOrder`), so a row can never be noted twice or not at all.
 *
 * A day-of pull keeps its lifecycle status (`entered`) and records the pull in
 * the check-in column, which is how `deriveClassRowState` shows it "pulled".
 *
 * @module MyEntriesPage/modules/refundPlacement
 */

import type { EntryClass } from './my-entries-types';

export type RefundPlacementClass = Pick<EntryClass, 'status' | 'checkInStatus'>;

/** True when the class row, not the dog, owns any refund recorded against it. */
export function isRefundOwnedByRow(cls: RefundPlacementClass): boolean {
  return cls.status === 'withdrawn' || cls.status === 'scratched' || cls.checkInStatus === 'pulled';
}
