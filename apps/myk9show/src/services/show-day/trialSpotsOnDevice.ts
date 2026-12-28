import {
  replicatedClassesTable,
  replicatedEntriesTable,
  type ReplicatedTrial,
} from '@/services/replication';
import { SEAT_HOLDING_ENTRY_STATUSES } from '@/utils/waitlistCountSelectors';

/**
 * Entry spots left in a trial under its own limit (MYK9-3672), counted from this device's copy, or
 * null when it has no limit. Class changes saved offline into the trial hold their spots before any
 * pull shows them (MYK9-3139); a change inside the trial has already freed its old spot. The server
 * decides again when a change arrives, cart holds included.
 */
export async function trialSpotsOnDevice(
  trial: Pick<ReplicatedTrial, 'id' | 'maxTotalEntries'>
): Promise<number | null> {
  const limit = trial.maxTotalEntries;
  if (!limit || limit <= 0) return null;
  const classes = (await replicatedClassesTable.getClassesByTrial(trial.id)).filter(
    cls => !cls.deletedAt
  );
  const taken = await Promise.all(
    classes.map(async cls => {
      const [entries, arriving] = await Promise.all([
        replicatedEntriesTable.getEntriesByClass(cls.id),
        replicatedEntriesTable.countPendingMovesInto(cls.id),
      ]);
      const seated = entries.filter(
        entry =>
          !(entry.deletedAt ?? entry.deleted_at) &&
          SEAT_HOLDING_ENTRY_STATUSES.has(entry.entryStatus ?? entry.entry_status ?? '')
      );
      return seated.length + arriving;
    })
  );
  return Math.max(0, limit - taken.reduce((sum, count) => sum + count, 0));
}
