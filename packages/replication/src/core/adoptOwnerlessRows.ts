import type { IDBPDatabase } from 'idb';
import type { PendingMutation, ReplicatedRow } from '../types';
import { REPLICATION_STORES } from './DatabaseManager';

/**
 * Hands OWNERLESS rows to `owner` when that account's queued work is the only
 * work on them (MYK9-2168, Codex round 2). A row stored before its table kept
 * owners (MYK9-1133) is invisible to every reader, its author included, so an
 * unsent edit made before the upgrade could never be read, rebased or shown in
 * conflict. Candidates are the rows `owner`'s own pending or failed mutations
 * on this table name, read through each queue's `tableName` index so other
 * tables' backlogs are never read. A row moves only if it is still ownerless and no other account (and no
 * legacy, ownerless mutation) has queued work on it, checked in one transaction
 * over the rows and both queues. Ownerless rows nobody queued work for stay
 * as they are: the account's next full download replaces them.
 *
 * @returns the number of rows handed over.
 */
export async function adoptOwnerlessRowsWithQueuedWork(
  db: IDBPDatabase,
  tableName: string,
  owner: string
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
  const queuedOn = async (
    store: typeof REPLICATION_STORES.PENDING_MUTATIONS | typeof REPLICATION_STORES.FAILED_MUTATIONS
  ) => (await tx.objectStore(store).index('tableName').getAll(tableName)) as PendingMutation[];
  const queued = [
    ...(await queuedOn(REPLICATION_STORES.PENDING_MUTATIONS)),
    ...(await queuedOn(REPLICATION_STORES.FAILED_MUTATIONS)),
  ];
  const candidates = new Set(queued.filter(m => m.authUserId === owner).map(m => String(m.rowId)));
  let adopted = 0;
  for (const id of candidates) {
    const row = (await rows.get([tableName, id])) as ReplicatedRow<unknown> | undefined;
    if (!row || row.ownerAuthUserId !== undefined) continue;
    // Unambiguous only: every queued mutation on the row is this account's.
    if (queued.some(m => String(m.rowId) === id && m.authUserId !== owner)) continue;
    await rows.put({ ...row, ownerAuthUserId: owner });
    adopted++;
  }
  await tx.done;
  return adopted;
}
