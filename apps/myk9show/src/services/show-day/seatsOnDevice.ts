import type { ReplicatedClass, ReplicatedEntry, ReplicatedTrial } from '@/services/replication';
import { SEAT_HOLDING_ENTRY_STATUSES } from '@/utils/waitlistCountSelectors';

/**
 * Seats taken in these classes on this device's copy: the statuses the server's capacity gate
 * counts (MYK9-754), plus class changes saved offline into them, which hold their seats before any
 * pull shows them (MYK9-3139). `pendingMoves` is `replicatedEntriesTable.pendingMoveTargets()`,
 * read once by the caller however many classes it asks about. The server decides again on upload.
 */
export function seatsTakenOnDevice(
  classIds: readonly string[],
  entries: readonly ReplicatedEntry[],
  pendingMoves: readonly string[]
): number {
  const ids = new Set(classIds);
  const seated = entries.filter(
    entry =>
      !(entry.deletedAt ?? entry.deleted_at) &&
      ids.has(entry.classId ?? entry.class_id ?? '') &&
      SEAT_HOLDING_ENTRY_STATUSES.has(entry.entryStatus ?? entry.entry_status ?? '')
  );
  return seated.length + pendingMoves.filter(id => ids.has(id)).length;
}

/** Spots left in a trial under its own limit (MYK9-3672); null when it has no limit. */
export function trialSpotsLeftOnDevice(
  trial: Pick<ReplicatedTrial, 'id' | 'maxTotalEntries'>,
  classes: readonly ReplicatedClass[],
  entries: readonly ReplicatedEntry[],
  pendingMoves: readonly string[]
): number | null {
  const limit = trial.maxTotalEntries;
  if (!limit || limit <= 0) return null;
  const classIds = classes
    .filter(cls => !cls.deletedAt && (cls.trialId ?? cls.trial_id) === trial.id)
    .map(cls => cls.id);
  return Math.max(0, limit - seatsTakenOnDevice(classIds, entries, pendingMoves));
}
