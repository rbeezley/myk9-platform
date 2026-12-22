/** Once per app build: refresh the saved entry copy when the server view behind it changes. */
import { SyncCacheWriter } from '@myk9/replication';
import { logger } from '@/services/LoggingService';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { mutationManager } from '@/services/replication/sharedMutationManager';

const ENTRY_RESULT_REPLICA_VERSION_KEY = 'myk9:entry-result-replica-version';
const ENTRY_RESULT_REPLICA_VERSION = '20260620-authenticated-entry-results-view-v2';
let entryResultReplicaVersionPromise: Promise<void> | null = null;

async function applyAuthenticatedEntryResultReplicaVersion(signal?: AbortSignal): Promise<void> {
  if (typeof window === 'undefined') return;
  // MYK9-1624: an aborted pass (offline, unmount) starts nothing destructive.
  if (signal?.aborted) return;

  try {
    if (
      window.localStorage.getItem(ENTRY_RESULT_REPLICA_VERSION_KEY) === ENTRY_RESULT_REPLICA_VERSION
    ) {
      return;
    }
  } catch (error) {
    logger.warn('Could not read entry result replica version', 'replication', { error });
  }

  const pendingCount = await mutationManager.getPendingCount();
  if (pendingCount > 0) {
    logger.warn(
      'Deferring entry result replica refresh while mutations are pending',
      'replication',
      {
        pendingCount,
      }
    );
    return;
  }

  const existingEntryIds = await replicatedEntriesTable.getAllLocalIds();
  // Re-checked after the awaits above and right before the clear: offline
  // downloads cannot refill a cache this empties (show-day data loss), and the
  // version marker below must not claim a refresh that never happened.
  if (signal?.aborted) return;
  if (existingEntryIds.size > 0) {
    await new SyncCacheWriter(replicatedEntriesTable, signal).clear();
  }

  try {
    window.localStorage.setItem(ENTRY_RESULT_REPLICA_VERSION_KEY, ENTRY_RESULT_REPLICA_VERSION);
  } catch (error) {
    logger.warn('Could not persist entry result replica version', 'replication', { error });
  }

  logger.info('Entry result replica cache refreshed for authenticated result view', 'replication');
}

export async function ensureAuthenticatedEntryResultReplicaVersion(
  signal?: AbortSignal
): Promise<void> {
  if (entryResultReplicaVersionPromise) {
    return entryResultReplicaVersionPromise;
  }

  const operation = applyAuthenticatedEntryResultReplicaVersion(signal);
  entryResultReplicaVersionPromise = operation;
  try {
    await operation;
  } finally {
    if (entryResultReplicaVersionPromise === operation) {
      entryResultReplicaVersionPromise = null;
    }
  }
}
