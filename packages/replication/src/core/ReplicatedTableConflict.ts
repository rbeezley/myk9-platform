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

  return {
    ...existingRow,
    isDirty: true,
    syncStatus: 'conflict',
    conflict,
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

/**
 * The conflict as the person should see it now (MYK9-2357): the stored snapshot, with the row's
 * current version and local values. A local edit made while a notice is open bumps the row but
 * leaves the stored snapshot, so a prompt built from this one names the version it showed.
 */
export function currentConflict<T>(row: ReplicatedRow<T>): ReplicationConflictSnapshot<T> {
  return { ...row.conflict!, localVersion: row.version, localData: row.data };
}

export function getConflictSnapshots<T>(
  rows: Array<ReplicatedRow<T>>
): Array<ReplicationConflictSnapshot<T>> {
  return rows
    .filter(row => row.syncStatus === 'conflict' && row.conflict !== undefined)
    .map(currentConflict);
}

/**
 * What tells one conflict prompt from the next on the same row. A replacement snapshot may
 * arrive without `row.version` moving, but it is built at a new `detectedAt` and names the
 * server version it lost to; a local edit moves the row version (`localVersion` of
 * `currentConflict`).
 */
export function conflictIdentity(
  conflict: Pick<ReplicationConflictSnapshot, 'detectedAt' | 'remoteServerVersion' | 'localVersion'>
): string {
  return `${conflict.detectedAt}:${conflict.remoteServerVersion}:${conflict.localVersion}`;
}

/** The row version and conflict a resolution (or a prompt) was read against. */
export interface ConflictClaim {
  version: number;
  conflictId: string;
}

/** The claim a resolution makes from its first read of the row. */
export function claimFor<T>(row: ReplicatedRow<T>): ConflictClaim | undefined {
  return row.conflict
    ? { version: row.version, conflictId: conflictIdentity(currentConflict(row)) }
    : undefined;
}

/**
 * True only while the row is still in conflict and, when a claim is given, still holds the very
 * conflict, at the very version, the claim names.
 */
export function holdsConflictClaim<T>(
  row: ReplicatedRow<T> | null | undefined,
  claim?: ConflictClaim
): boolean {
  if (!row || row.syncStatus !== 'conflict' || !row.conflict) return false;
  if (!claim) return true;
  return (
    row.version === claim.version && conflictIdentity(currentConflict(row)) === claim.conflictId
  );
}

/** The prompt a person was shown: the conflict and the row version it named. */
export type ConflictPromptIdentity = Pick<
  ReplicationConflictSnapshot,
  'detectedAt' | 'remoteServerVersion' | 'localVersion'
>;

/** Whether the row still holds the very conflict, at the very row version, a prompt showed. */
export function holdsPromptedConflict<T>(
  row: ReplicatedRow<T> | null | undefined,
  prompt: ConflictPromptIdentity
): boolean {
  return (
    holdsConflictClaim(row) && conflictIdentity(currentConflict(row!)) === conflictIdentity(prompt)
  );
}
