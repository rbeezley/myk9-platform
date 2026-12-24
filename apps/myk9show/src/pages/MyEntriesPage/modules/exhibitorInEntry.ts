/**
 * Exhibitor-facing "your dog is in" predicate for My Shows.
 *
 * @module MyEntriesPage/modules/exhibitorInEntry
 */

import { EntryStatus } from '@/types/show-registration-types';

/**
 * A confirmed entry, including one that has since been scored (COMPLETED) or
 * has a pending move-up request. Kept local to My Entries on purpose — the
 * shared `isAcceptedEntry` stays strict (ACCEPTED only) so secretary Entry
 * Management's Accepted/Pending buckets are unchanged.
 */
export function isExhibitorInEntry(e: { entryStatus: EntryStatus }): boolean {
  return (
    e.entryStatus === EntryStatus.ACCEPTED ||
    e.entryStatus === EntryStatus.COMPLETED ||
    e.entryStatus === EntryStatus.MOVE_UP_REQUESTED
  );
}
