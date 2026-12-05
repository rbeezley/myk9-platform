import { isHeldEntry } from '@/features/dogs/identity';
import { isLiveEntry } from '@/lib/reports/akcReportAccounting';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

/**
 * MYK9-2691: the one rule for which entries may print an armband label.
 *
 * The label rows (dog, handler, breed, trial date) come from a server read, but whether an
 * entry is withdrawn, pulled, moved or deleted comes from this device's replica whenever the
 * replica holds the entry. The replica is where an offline or just-made pull, withdrawal or
 * put-back lands first, and it updates live while the labels are open. The server row's status
 * is used only for an entry the replica does not hold.
 *
 * Registration holds (an entry awaiting a registration number) are a separate rule: an entry
 * is held if either the server or the replica says so (MYK9-1162).
 */

/** What the replica says about one entry. */
export interface ReplicaLabelVerdict {
  entryStatus: string | null;
  checkInStatus: string | null;
  deleted: boolean;
  held: boolean;
}

export type ReplicaLabelVerdicts = ReadonlyMap<string, ReplicaLabelVerdict>;

/** The replica's verdict for every entry of `showId`, tombstones included. */
export function replicaLabelVerdicts(
  rows: readonly ReplicatedEntry[],
  showId: string
): Map<string, ReplicaLabelVerdict> {
  const verdicts = new Map<string, ReplicaLabelVerdict>();
  for (const row of rows) {
    if (row.showId !== showId) continue;
    verdicts.set(String(row.id), {
      entryStatus: row.entryStatus ?? null,
      checkInStatus: row.checkInStatus ?? null,
      deleted: !!(row.deletedAt ?? row.deleted_at),
      held: isHeldEntry(row),
    });
  }
  return verdicts;
}

/** A stable string of the verdicts, so an unrelated replica write does not rebuild the labels. */
export function replicaLabelVerdictsKey(verdicts: ReplicaLabelVerdicts): string {
  return [...verdicts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([id, v]) =>
        `${id}:${v.entryStatus ?? ''}:${v.checkInStatus ?? ''}:${v.deleted ? 1 : 0}:${v.held ? 1 : 0}`
    )
    .join('|');
}

interface LabelStatusFields {
  id: string;
  entryStatus?: string | null;
  checkInStatus?: string | null;
}

/**
 * The entry with its status taken from the replica when the replica holds it, so every
 * consumer of the label entries (day list, dog picker, preset, print) sees the same status.
 */
export function withReplicaStatus<T extends LabelStatusFields>(
  entry: T,
  verdicts: ReplicaLabelVerdicts
): T {
  const verdict = verdicts.get(entry.id);
  if (!verdict) return entry;
  return { ...entry, entryStatus: verdict.entryStatus, checkInStatus: verdict.checkInStatus };
}

/** Whether the entry may print a label. Call with the entry as `withReplicaStatus` returns it. */
export function isArmbandLabelEligible(
  entry: LabelStatusFields,
  verdicts: ReplicaLabelVerdicts,
  serverHeldIds: ReadonlySet<string>
): boolean {
  const verdict = verdicts.get(entry.id);
  if (verdict?.deleted) return false;
  if (serverHeldIds.has(entry.id) || verdict?.held) return false;
  return isLiveEntry(entry);
}
