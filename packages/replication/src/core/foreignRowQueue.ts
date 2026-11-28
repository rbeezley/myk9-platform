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

/** The stores a bulk write's transaction opens: the rows, plus both queues it reads. */
export const BATCH_WRITE_STORES = [
  REPLICATION_STORES.REPLICATED_TABLES,
  REPLICATION_STORES.PENDING_MUTATIONS,
  REPLICATION_STORES.FAILED_MUTATIONS,
];

export type BatchWriteTransaction = IDBPTransaction<unknown, string[], 'readwrite'>;

/** Failed-mutation row ids per table, read once per transaction (lazily, on the first lookup). */
const failedIdsByTx = new WeakMap<object, Map<string, Set<string>>>();

async function failedRowIds(tx: BatchWriteTransaction, tableName: string): Promise<Set<string>> {
  let byTable = failedIdsByTx.get(tx);
  if (!byTable) {
    byTable = new Map();
    failedIdsByTx.set(tx, byTable);
  }
  let ids = byTable.get(tableName);
  if (!ids) {
    const failed = (await tx
      .objectStore(REPLICATION_STORES.FAILED_MUTATIONS)
      .index('tableName')
      .getAll(tableName)) as Array<{ rowId?: unknown }>;
    ids = new Set(failed.map(mutation => String(mutation.rowId)));
    byTable.set(tableName, ids);
  }
  return ids;
}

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
  return (await failedRowIds(tx, tableName)).has(rowId);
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
  // Every takeover of another account's row asks the queue first, whatever the
  // version comparison says: an equal or newer download must not overwrite and
  // reassign a row whose owner still has unsent work on it.
  const hasQueuedWork = foreign
    ? await rowHasQueuedMutation(tx, tableName, existingRow.id)
    : undefined;
  if (hasQueuedWork) return true;
  return shouldKeepNewerRow(
    existingRow,
    remoteServerVersion,
    ownerAuthUserId,
    versionAtFetch,
    hasQueuedWork
  );
}
