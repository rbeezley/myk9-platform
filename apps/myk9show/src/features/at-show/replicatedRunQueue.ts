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
import { isAwaitingApproval, isInRunningLine } from '@/features/_shared/entryAccounting';

/** A replicated row plus the normalized fields the run queue sorts on. */
export interface ReplicatedQueueEntry extends RunQueueEntry {
  entry: ReplicatedEntry;
}

function parseArmband(entry: ReplicatedEntry): number {
  const raw = entry.armband ?? entry.armbandNumber;
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * The status the run queue actually cares about.
 *
 * Replicated rows carry TWO status axes: `check_in_status` (the show-day flow —
 * this is where `pulled` and `in-ring` live, see CheckInStatus in @myk9/core)
 * and `entry_status` (the registration lifecycle). `isInQueue` / `isInRingEntry`
 * test for `pulled` / `in-ring`, so every state meaning "won't run" is folded
 * onto `pulled` and a single field answers queue membership.
 *
 * MEMBERSHIP IS `isInRunningLine` (`isRunnableEntry` less a recorded withdrawn result, MYK9-2630),
 * AND NOTHING ELSE DECIDES IT (MYK9-645).
 * The check-in axis is read only AFTER that predicate says yes, because the
 * two orderings are not equivalent: a withdrawn row carrying a stale
 * `check_in_status: 'in-ring'` (`entries.94db1b95` on staging) was announced as
 * the dog in the ring while listed under Not running, and an unscored row with
 * `result_status: 'absent'` was offered as "next up" after the counts had
 * already settled it. An in-ring flag on a row nobody expects to run is stale
 * data, not a ring state.
 *
 * A Pending (not yet approved) dog is runnable by that predicate but is not in line: it is flagged
 * `awaitingApproval` (the one Pending predicate, MYK9-2391) and the queue leaves it out of the
 * line and the ring, so every reader of the queue agrees. It keeps its run number.
 *
 * This module holds NO status list of its own; adding one back is how the last
 * three rounds of this bug happened.
 */
function queueStatus(entry: ReplicatedEntry): string | undefined {
  if (!isInRunningLine(entry)) return 'pulled';

  const checkIn = entry.checkInStatus ?? entry.check_in_status;
  return checkIn ?? entry.status ?? entry.entryStatus;
}

export function toRunQueueEntry(entry: ReplicatedEntry): ReplicatedQueueEntry {
  return {
    id: entry.id,
    armband: parseArmband(entry),
    armbandLabel: entry.armband ?? entry.armbandNumber ?? null,
    // Replicated rows carry run order under `runOrder`; ringside sorts on
    // `exhibitorOrder`, so map it across rather than adding a second sort key.
    exhibitorOrder: entry.runOrder ?? null,
    isScored: entry.isScored ?? entry.is_scored ?? false,
    status: queueStatus(entry),
    awaitingApproval: isAwaitingApproval(entry),
    // A dog sent into the ring on show day may be flagged only by the check-in
    // status, with neither boolean alias set -- but only a RUNNABLE row can be
    // in the ring at all. `isInRingEntry` ORs this flag with the status, so
    // leaving it ungated would re-announce exactly the stale row `queueStatus`
    // just excluded.
    inRing:
      isInRunningLine(entry) &&
      ((entry.isInRing ?? entry.is_in_ring ?? false) ||
        (entry.checkInStatus ?? entry.check_in_status) === 'in-ring'),
    entry,
  };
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
