import type { ReplicatedRow, ReplicationConflictSnapshot } from '../types';
import { isOlderThanRow } from './ReplicatedTableRowState';

/**
 * @param remoteServerVersion the detecting snapshot's raw server version;
 *   a snapshot older than the row's token marks nothing (MYK9-794).
 */
export function applyConflictSnapshot<T>(
  existingRow: ReplicatedRow<T> | undefined,
  conflict: ReplicationConflictSnapshot<T>,
  remoteServerVersion?: number
): ReplicatedRow<T> | null {
  if (
    !existingRow ||
    existingRow.version !== conflict.localVersion ||
    isOlderThanRow(existingRow, remoteServerVersion)
  ) {
    return null;
  }

  // MYK9-2357: a replacement snapshot must be told apart from the one a person is looking at,
  // and it arrives at the same row version, so its identity (`detectedAt`) always moves forward.
  const previousDetectedAt = existingRow.conflict?.detectedAt;
  const nextConflict =
    previousDetectedAt !== undefined && conflict.detectedAt <= previousDetectedAt
      ? { ...conflict, detectedAt: previousDetectedAt + 1 }
      : conflict;

  return {
    ...existingRow,
    isDirty: true,
    syncStatus: 'conflict',
    conflict: nextConflict,
  };
}

/** MYK9-2357: what a resolution read when it started. The row is released only if it still
 *  holds this exact version and this exact conflict. */
export interface ConflictGuard {
  version: number;
  detectedAt: number;
}

/** The person's choice was made against a row or conflict that has since changed. The
 *  conflict is left in place so they can choose again. */
export class ConflictChangedError extends Error {
  constructor(message = 'The conflict changed while it was being resolved') {
    super(message);
    this.name = 'ConflictChangedError';
  }
}

export function isConflictGuardCurrent<T>(
  row: ReplicatedRow<T> | undefined,
  guard: ConflictGuard | undefined
): boolean {
  if (!guard) return true;
  return (
    !!row &&
    row.version === guard.version &&
    row.syncStatus === 'conflict' &&
    row.conflict?.detectedAt === guard.detectedAt
  );
}

export function clearConflictSnapshot<T>(
  existingRow: ReplicatedRow<T> | undefined,
  newServerVersion?: number
): ReplicatedRow<T> | null {
  if (!existingRow || existingRow.syncStatus !== 'conflict') {
    return null;
  }

  return {
    ...existingRow,
    syncStatus: 'pending',
    conflict: undefined,
    ...(newServerVersion !== undefined && { serverVersion: newServerVersion }),
  };
}

export interface BuildRemoteReplacementRowOptions<T extends { id: string }> {
  tableName: string;
  id: string;
  remoteData: T;
  existingRow: ReplicatedRow<T> | undefined;
  remoteServerVersion?: number;
  now?: number;
}

export function buildRemoteReplacementRow<T extends { id: string }>({
  tableName,
  id,
  remoteData,
  existingRow,
  remoteServerVersion,
  now = Date.now(),
}: BuildRemoteReplacementRowOptions<T>): ReplicatedRow<T> {
  const normalizedId = String(id);

  return {
    tableName,
    id: normalizedId,
    data: { ...remoteData, id: normalizedId } as T,
    version: existingRow ? existingRow.version + 1 : 1,
    lastSyncedAt: now,
    lastAccessedAt: now,
    accessCount: existingRow?.accessCount || 0,
    lastModifiedAt: now,
    isDirty: false,
    syncStatus: 'synced',
    baseData: undefined,
    baseVersion: undefined,
    serverVersion: remoteServerVersion ?? existingRow?.serverVersion,
    conflict: undefined,
    // Whose row it is does not change when the server's copy replaces its data.
    ...(existingRow?.ownerAuthUserId !== undefined && {
      ownerAuthUserId: existingRow.ownerAuthUserId,
    }),
  };
}

export function getConflictSnapshots<T>(
  rows: Array<ReplicatedRow<T>>
): Array<ReplicationConflictSnapshot<T>> {
  return rows
    .filter(row => row.syncStatus === 'conflict' && row.conflict !== undefined)
    .map(row => row.conflict!);
}
