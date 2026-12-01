import { unwrap, type IDBPDatabase } from 'idb';
import { REPLICATION_STORES } from './core/DatabaseManager';
import type { PendingMutation } from './types';

/**
 * MYK9-2359: move a failed write back to the upload queue, but only if the failed record is
 * still there when the transaction reads it. Discard may have removed it while Try again waited
 * on the sign-in check, and a requeued copy would bring back what the person discarded.
 *
 * @returns true when the write was requeued; false when it was gone and nothing was written.
 */
export async function requeueIfStillFailed(
  db: IDBPDatabase,
  mutationId: string,
  requeued: PendingMutation
): Promise<boolean> {
  const tx = (unwrap(db) as IDBDatabase).transaction(
    [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.FAILED_MUTATIONS],
    'readwrite'
  );
  const pendingStore = tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS);
  const failedStore = tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS);
  let requeuedHere = false;

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Retry transaction aborted'));
    const read = failedStore.get(mutationId);
    read.onsuccess = () => {
      if (!read.result) return;
      requeuedHere = true;
      pendingStore.put(requeued);
      failedStore.delete(mutationId);
    };
  });
  return requeuedHere;
}
