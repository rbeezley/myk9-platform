import { unwrap, type IDBPDatabase } from 'idb';
import { REPLICATION_STORES } from './core/DatabaseManager';
import type { PendingMutation, ReplicatedRow } from './types';

export interface QueuedWithRow {
  mutation: PendingMutation | undefined;
  row: ReplicatedRow<unknown> | undefined;
}

/**
 * A queued mutation and the row it writes, read in ONE readonly transaction (MYK9-2357). The
 * uploader decides on both: a row held in conflict holds its writes back. Read in two
 * transactions, a conflict choice could commit between them, so the uploader would see the
 * write from before "Keep the other change" deleted it and the row from after it was released,
 * and send the value the person just discarded. One transaction sees the choice wholly or not
 * at all. The transaction opens before this returns, so it is ordered before any write a
 * caller issues afterwards.
 */
export function readQueuedWithRow(db: IDBPDatabase, mutationId: string): Promise<QueuedWithRow> {
  const tx = (unwrap(db) as IDBDatabase).transaction(
    [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.REPLICATED_TABLES],
    'readonly'
  );
  const result: QueuedWithRow = { mutation: undefined, row: undefined };
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Queue read aborted'));
    const read = tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS).get(mutationId);
    read.onsuccess = () => {
      const mutation = read.result as PendingMutation | undefined;
      result.mutation = mutation;
      if (!mutation) return;
      const rowRead = tx
        .objectStore(REPLICATION_STORES.REPLICATED_TABLES)
        .get([mutation.tableName, String(mutation.rowId)]);
      rowRead.onsuccess = () => {
        result.row = rowRead.result as ReplicatedRow<unknown> | undefined;
      };
    };
  });
}
