import { unwrap, type IDBPDatabase } from 'idb';
import { abortReason } from './mutation-utils';
import { REPLICATION_STORES } from './core/DatabaseManager';
import type { PendingMutation } from './types';

/**
 * MYK9-2359: move a failed write back to the upload queue, but only if the failed record is
 * still there when the transaction reads it. Discard may have removed it while Try again waited
 * on the sign-in check, and a requeued copy would bring back what the person discarded.
 *
 * MYK9-2609: the abort check sits in the same read callback as the write, so a Try again that was
 * cancelled (timed out, or overtaken by Discard) before this point can never requeue afterwards.
 *
 * @returns true when the write was requeued; false when it was gone and nothing was written.
 * @throws the signal's reason when it was aborted before the write; nothing is written then.
 */
export async function requeueIfStillFailed(
  db: IDBPDatabase,
  mutationId: string,
  requeued: PendingMutation,
  signal?: AbortSignal
): Promise<boolean> {
  const tx = (unwrap(db) as IDBDatabase).transaction(
    [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.FAILED_MUTATIONS],
    'readwrite'
  );
  const pendingStore = tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS);
  const failedStore = tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS);
  let requeuedHere = false;
  let abortedHere = false;

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Retry transaction aborted'));
    const read = failedStore.get(mutationId);
    read.onsuccess = () => {
      if (!read.result) return;
      if (signal?.aborted) {
        abortedHere = true;
        return;
      }
      requeuedHere = true;
      pendingStore.put(requeued);
      failedStore.delete(mutationId);
    };
  });
  if (abortedHere && signal) throw abortReason(signal);
  return requeuedHere;
}

/** What Discard found: removed it, found it back in the upload queue, or found neither. */
export type DiscardResult = 'discarded' | 'queued' | 'gone';

/**
 * MYK9-2609: Discard's counterpart. Re-read and delete in one transaction, so a Try again that
 * requeued the write in between is reported as `queued` (it will still be sent), never as
 * discarded. `deleted` is the record this transaction removed, for the caller's cleanup.
 */
export async function deleteIfStillFailed(
  db: IDBPDatabase,
  mutationId: string,
  authUserId: string
): Promise<{ result: DiscardResult; deleted?: PendingMutation }> {
  const tx = (unwrap(db) as IDBDatabase).transaction(
    [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.FAILED_MUTATIONS],
    'readwrite'
  );
  const pendingStore = tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS);
  const failedStore = tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS);
  let result: DiscardResult = 'gone';
  let deleted: PendingMutation | undefined;

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Discard transaction aborted'));
    const read = failedStore.get(mutationId);
    read.onsuccess = () => {
      const failed = read.result as PendingMutation | undefined;
      if (failed) {
        // Someone else's write is not this Discard's to remove.
        if (failed.authUserId !== authUserId) return;
        result = 'discarded';
        deleted = failed;
        failedStore.delete(mutationId);
        return;
      }
      const queued = pendingStore.get(mutationId);
      queued.onsuccess = () => {
        const mutation = queued.result as PendingMutation | undefined;
        if (mutation?.authUserId === authUserId) result = 'queued';
      };
    };
  });
  return { result, ...(deleted && { deleted }) };
}
