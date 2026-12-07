/**
 * replicatedRunQueue — adapts offline-first `ReplicatedEntry` rows onto the
 * shared run-queue primitive in @myk9/ringside.
 *
 * Why this exists: replicated rows carry the same facts under several names
 * (`isScored`/`is_scored`, `isInRing`/`is_in_ring`, `status`/`entryStatus`),
 * store the armband as a *string*, and order by `runOrder` rather than the
 * ringside `exhibitorOrder`. Normalizing in one place keeps every at-show
 * consumer — class-row next-up preview,
 * favorite-dog push proximity — on one ordering rule instead of three.
 *
 * The row itself is carried through untouched, so callers keep `dogCallName`
 * and `dogBreed` for display.
 */

import {
  compareByRunOrder,
  findInRingEntry,
  isInQueue,
  nextPendingCandidates,
  pendingByRunOrder,
  type RunQueueEntry,
} from '@myk9/ringside';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { toRunOrderRow } from '../../../../../supabase/functions/_shared/runOrder';

/** A replicated row plus the normalized fields the run queue sorts on. */
export interface ReplicatedQueueEntry extends RunQueueEntry {
  entry: ReplicatedEntry;
}

/**
 * A replicated row as the run queue reads it: the shared run-order row (`toRunOrderRow`,
 * MYK9-2630). Membership, the held test, the armband label and the not-running word are decided
 * there, once, for this queue, Show Desk and the exhibitor's queue alike (MYK9-645). This module
 * maps field names only; it holds no status list or rule of its own.
 */
export function toRunQueueEntry(entry: ReplicatedEntry): ReplicatedQueueEntry {
  const row = toRunOrderRow({
    id: entry.id,
    runOrder: entry.runOrder ?? null,
    armband: entry.armband ?? entry.armbandNumber,
    entryStatus: entry.entryStatus ?? entry.entry_status ?? entry.status,
    checkInStatus: entry.checkInStatus ?? entry.check_in_status,
    resultStatus: entry.resultStatus ?? entry.result_status,
    isScored: entry.isScored ?? entry.is_scored,
    isInRing: entry.isInRing ?? entry.is_in_ring,
    deleted: (entry.deletedAt ?? entry.deleted_at) != null,
    held: entry.awaitingRegistrationNumber ?? entry.awaiting_registration_number,
    // MYK9-2786: done in this class while the result is withheld from this caller.
    finished: entry.isFinished ?? entry.is_finished,
  });
  return { ...row, entry };
}

/** Every replicated entry still waiting to run, in run order. */
export function pendingReplicatedByRunOrder(entries: ReplicatedEntry[]): ReplicatedEntry[] {
  return pendingByRunOrder(entries.map(toRunQueueEntry)).map(row => row.entry);
}

/**
 * Dogs still to run in this class, the in-ring dog included: the rows the queue itself calls
 * waiting or in the ring. The class row's "remaining" reads this, so it counts the very dogs the
 * queue names as next up (MYK9-2391).
 */
export function remainingReplicated(entries: ReplicatedEntry[]): number {
  return entries.map(toRunQueueEntry).filter(isInQueue).length;
}

/** The next `limit` replicated entries due to run, in run order. */
export function nextPendingReplicated(
  entries: ReplicatedEntry[],
  limit: number
): ReplicatedEntry[] {
  return nextPendingCandidates(entries.map(toRunQueueEntry), limit).map(row => row.entry);
}

/**
 * The replicated entry currently in the ring, or null. When stale data flags
 * more than one dog (a merged A & B card can), the first by run order wins, the
 * same comparator the entry list sorts with, so card and list name the same dog.
 */
export function inRingReplicated(entries: ReplicatedEntry[]): ReplicatedEntry | null {
  return findInRingEntry(entries.map(toRunQueueEntry).sort(compareByRunOrder))?.entry ?? null;
}
