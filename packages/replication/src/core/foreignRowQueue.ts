/**
 * Whether a bulk download write must keep a row the device holds, decided
 * INSIDE the write's transaction: the pure rule (`shouldKeepNewerRow`) plus the
 * one fact it cannot see, whether another account's copy has unsent work in the
 * mutation queue (MYK9-2507).
 */

import type { IDBPTransaction } from 'idb';
import type { ReplicatedRow } from '../types';
import { REPLICATION_STORES } from './DatabaseManager';
import { shouldKeepNewerRow } from './downloadRowGuards';
import { isOlderThanRow } from './ReplicatedTableRowState';

/** The stores a bulk write's transaction opens: the rows, plus both queues it reads. */
export const BATCH_WRITE_STORES = [
  REPLICATION_STORES.REPLICATED_TABLES,
  REPLICATION_STORES.PENDING_MUTATIONS,
  REPLICATION_STORES.FAILED_MUTATIONS,
];

export type BatchWriteTransaction = IDBPTransaction<unknown, string[], 'readwrite'>;

/** A pending or failed mutation for this row under ANY account. */
async function rowHasQueuedMutation(
  tx: BatchWriteTransaction,
  tableName: string,
  rowId: string
): Promise<boolean> {
  const pending = await tx
    .objectStore(REPLICATION_STORES.PENDING_MUTATIONS)
    .index('tableName_rowId')
    .count([tableName, rowId]);
  if (pending > 0) return true;
  const failed = (await tx
    .objectStore(REPLICATION_STORES.FAILED_MUTATIONS)
    .index('tableName')
    .getAll(tableName)) as Array<{ rowId?: string }>;
  return failed.some(mutation => String(mutation.rowId) === rowId);
}

export async function shouldKeepNewerRowInTx<T extends { id: string }>(
  tx: BatchWriteTransaction,
  tableName: string,
  existingRow: ReplicatedRow<T> | undefined,
  remoteServerVersion: number | undefined,
  ownerAuthUserId: string | undefined,
  versionAtFetch?: number
): Promise<boolean> {
  const foreign =
    existingRow !== undefined &&
    ownerAuthUserId !== undefined &&
    existingRow.ownerAuthUserId !== undefined &&
    existingRow.ownerAuthUserId !== ownerAuthUserId;
  // Only another account's older-than-stored row needs the queue read.
  const hasQueuedWork =
    foreign && isOlderThanRow(existingRow, remoteServerVersion)
      ? await rowHasQueuedMutation(tx, tableName, existingRow.id)
      : undefined;
  return shouldKeepNewerRow(
    existingRow,
    remoteServerVersion,
    ownerAuthUserId,
    versionAtFetch,
    hasQueuedWork
  );
}
