import type { IDBPDatabase } from 'idb';
import type { PendingMutation, ReplicatedRow } from '../types';
import { REPLICATION_STORES } from './DatabaseManager';

/**
 * Hands OWNERLESS rows to `owner` when that account's queued work is the only
 * work on them (MYK9-2168, Codex round 2). A row stored before its table kept
 * owners (MYK9-1133) is invisible to every reader, its author included, so an
 * unsent edit made before the upgrade could never be read, rebased or shown in
 * conflict. `rowIds` are the rows `owner`'s own pending or failed mutations
 * name. A row moves only if it is still ownerless and no other account (and no
 * legacy, ownerless mutation) has queued work on it, checked in one transaction
 * over the rows and both queues. Ownerless rows nobody queued work for stay
 * as they are: the account's next full download replaces them.
 *
 * @returns the number of rows handed over.
 */
export async function adoptOwnerlessRowsWithQueuedWork(
  db: IDBPDatabase,
  tableName: string,
  owner: string,
  rowIds: Iterable<string>
): Promise<number> {
  const tx = db.transaction(
    [
      REPLICATION_STORES.REPLICATED_TABLES,
      REPLICATION_STORES.PENDING_MUTATIONS,
      REPLICATION_STORES.FAILED_MUTATIONS,
    ],
    'readwrite'
  );
  const rows = tx.objectStore(REPLICATION_STORES.REPLICATED_TABLES);
  const failedForTable = (await tx
    .objectStore(REPLICATION_STORES.FAILED_MUTATIONS)
    .index('tableName')
    .getAll(tableName)) as PendingMutation[];
  let adopted = 0;
  for (const id of new Set(Array.from(rowIds, String))) {
    const row = (await rows.get([tableName, id])) as ReplicatedRow<unknown> | undefined;
    if (!row || row.ownerAuthUserId !== undefined) continue;
    const pending = (await tx
      .objectStore(REPLICATION_STORES.PENDING_MUTATIONS)
      .index('tableName_rowId')
      .getAll([tableName, id])) as PendingMutation[];
    const queued = [...pending, ...failedForTable.filter(m => String(m.rowId) === id)];
    if (queued.length === 0 || queued.some(m => m.authUserId !== owner)) continue;
    await rows.put({ ...row, ownerAuthUserId: owner });
    adopted++;
  }
  await tx.done;
  return adopted;
}
