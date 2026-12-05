import { isHeldEntry } from '@/features/dogs/identity';
import { isLiveEntry } from '@/lib/reports/akcReportAccounting';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

/**
 * MYK9-2691: the one rule for which entries may print an armband label.
 *
 * The label rows (dog, handler, breed, trial date) come from a server read. Whether an entry
 * is withdrawn, pulled, moved or deleted can come from two places: that server row, or this
 * device's replica, which updates live while the labels are open. Where the two agree there is
 * nothing to decide. Where they disagree, the replica wins when it holds a change this device
 * has not sent yet (a pull or put-back made here, online or queued offline) or when its row is
 * newer than the server row; otherwise the server row wins (a change synced from another device
 * that this replica has not caught up with). An entry the replica stopped holding while the
 * labels were open (a confirmed deletion evicts the row) is left out until a server read newer
 * than its disappearance says otherwise.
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
  updatedAt: string | null;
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
      updatedAt: row.updated_at ?? null,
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
        `${id}:${v.entryStatus ?? ''}:${v.checkInStatus ?? ''}:${v.deleted ? 1 : 0}:${v.held ? 1 : 0}:${v.updatedAt ?? ''}`
    )
    .join('|');
}

function verdictAllowsLabel(verdict: ReplicaLabelVerdict): boolean {
  return !verdict.deleted && isLiveEntry(verdict);
}

/** Entries whose server row and replica row disagree on whether a label may print. */
export function labelStatusConflicts(
  entries: readonly LabelStatusFields[],
  verdicts: ReplicaLabelVerdicts
): string[] {
  return entries
    .filter(entry => {
      const verdict = verdicts.get(entry.id);
      return !!verdict && verdictAllowsLabel(verdict) !== isLiveEntry(entry);
    })
    .map(entry => entry.id);
}

/** For a disagreeing entry: whether the replica's status wins over the server row's. */
export function replicaStatusWins(
  verdict: ReplicaLabelVerdict,
  serverUpdatedAt: string | null | undefined,
  hasLocalWork: boolean
): boolean {
  if (hasLocalWork) return true;
  const replicaMs = Date.parse(verdict.updatedAt ?? '');
  if (Number.isNaN(replicaMs)) return false;
  const serverMs = Date.parse(serverUpdatedAt ?? '');
  return Number.isNaN(serverMs) || replicaMs > serverMs;
}

export interface LabelStatusContext {
  verdicts: ReplicaLabelVerdicts;
  /** `updated_at` of each server label row, by entry id. */
  serverUpdatedAt: ReadonlyMap<string, string | null>;
  /** Disagreeing entries whose replica row holds a change this device has not sent. */
  localWorkIds: ReadonlySet<string>;
  /** Entries the replica stopped holding while the labels were open, with when (ms). */
  vanishedAt: ReadonlyMap<string, number>;
  /** When the server label rows were read (ms). */
  serverReadAt: number;
  serverHeldIds: ReadonlySet<string>;
}

/**
 * The entry as it may print, with the status every consumer (day list, dog picker, preset,
 * print) should see, or `null` when it gets no label.
 */
export function resolveArmbandLabelEntry<T extends LabelStatusFields>(
  entry: T,
  context: LabelStatusContext
): T | null {
  const vanishedAt = context.vanishedAt.get(entry.id);
  if (vanishedAt !== undefined && vanishedAt >= context.serverReadAt) return null;
  const verdict = context.verdicts.get(entry.id);
  if (context.serverHeldIds.has(entry.id) || verdict?.held) return null;

  const agrees = !!verdict && verdictAllowsLabel(verdict) === isLiveEntry(entry);
  const useReplica =
    !!verdict &&
    (agrees ||
      replicaStatusWins(
        verdict,
        context.serverUpdatedAt.get(entry.id),
        context.localWorkIds.has(entry.id)
      ));
  if (!verdict || !useReplica) return isLiveEntry(entry) ? entry : null;
  if (!verdictAllowsLabel(verdict)) return null;
  return { ...entry, entryStatus: verdict.entryStatus, checkInStatus: verdict.checkInStatus };
}
