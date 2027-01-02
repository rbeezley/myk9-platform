/**
 * The ids of writes this device still holds, waiting or stopped, from ANY account, for a queued
 * write that must reach the server after them (one read of the queue and its dead letters). A
 * write saved by another account holds the dependent one until that account sends it, instead of
 * the dependent write reaching the server first.
 */
import { databaseManager, REPLICATION_STORES, type PendingMutation } from '@myk9/replication';

export async function readUnsentWriteIds(
  wanted: (mutation: PendingMutation) => boolean
): Promise<string[]> {
  const db = await databaseManager.getDatabase('MutationManager');
  const tx = db.transaction(
    [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.FAILED_MUTATIONS],
    'readonly'
  );
  const [pending, failed] = (await Promise.all([
    tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS).getAll(),
    tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS).getAll(),
  ])) as [PendingMutation[], PendingMutation[]];
  await tx.done;
  return [...pending, ...failed].filter(wanted).map(mutation => mutation.id);
}
