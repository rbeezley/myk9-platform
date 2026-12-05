import { isHeldEntry } from '@/features/dogs/identity';
import { isLiveEntry } from '@/lib/reports/akcReportAccounting';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

/**
 * MYK9-2691: the one rule for which entries may print an armband label.
 *
 * The label rows (dog, handler, breed, trial date) come from a server read. Whether an entry is
 * withdrawn, pulled, moved or deleted is decided by this device's replica for every entry it
 * holds (owner decision, 2026-12-05): the replica is where a pull or put-back made here lands
 * first, online or offline, and it updates while the labels are open. The server row's status
 * is used only for an entry the replica does not hold. Accepted trade: a change made on another
 * device reaches the labels once this device has synced it. A row that leaves the replica (a
 * confirmed deletion evicts it) makes the label rows re-read from the server; offline, that
 * re-read fails and the cached row stays printable until the labels are reopened online (owner
 * decision, 2026-12-05).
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

interface LabelStatusFields {
  id: string;
  entryStatus?: string | null;
  checkInStatus?: string | null;
}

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

/**
 * The entry as it may print, carrying the status every consumer (day list, dog picker, preset,
 * print) should see, or `null` when it gets no label.
 */
export function resolveArmbandLabelEntry<T extends LabelStatusFields>(
  entry: T,
  verdicts: ReplicaLabelVerdicts,
  serverHeldIds: ReadonlySet<string>
): T | null {
  const verdict = verdicts.get(entry.id);
  if (serverHeldIds.has(entry.id) || verdict?.held) return null;
  if (!verdict) return isLiveEntry(entry) ? entry : null;
  if (verdict.deleted || !isLiveEntry(verdict)) return null;
  return { ...entry, entryStatus: verdict.entryStatus, checkInStatus: verdict.checkInStatus };
}
