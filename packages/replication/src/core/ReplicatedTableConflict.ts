import { deepEqual } from '../conflict/detectDirtyRowConflict';
import type { ReplicatedRow, ReplicationConflictSnapshot } from '../types';
import { isOlderThanRow } from './ReplicatedTableRowState';

/**
 * Whether two detections put the same question to the person about the server
 * copy. The local revision is left out: an edit keeps the stored snapshot while
 * the prompt shows the row as it is now, and the choice checks that revision.
 */
function asksTheSame<T>(a: ReplicationConflictSnapshot<T>, b: ReplicationConflictSnapshot<T>) {
  const question = (c: ReplicationConflictSnapshot<T>) => [
    c.remoteServerVersion,
    c.fields,
    c.serverWonFields,
    c.remoteData,
    c.baseData,
  ];
  return deepEqual(question(a), question(b), false);
}

/**
 * A download that re-reads the copy a row is already in conflict with keeps the
 * stored `detectedAt`, so the open prompt stays answerable (MYK9-3629).
 *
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

  const held = existingRow.syncStatus === 'conflict' ? existingRow.conflict : undefined;

  return {
    ...existingRow,
    isDirty: true,
    syncStatus: 'conflict',
    conflict:
      held && asksTheSame(held, conflict) ? { ...conflict, detectedAt: held.detectedAt } : conflict,
  };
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
