import { onlineManager } from '@tanstack/react-query';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';

/** A first sync that has not settled by now is stalled; the read goes ahead without it. */
export const FIRST_SYNC_WAIT_MS = 30_000;

/** One bounded wait per show's running sync, so a replaced read does not restart the clock. */
const waits = new Map<string, Promise<void>>();

function boundedWait(showId: string, running: Promise<void>): Promise<void> {
  const current = waits.get(showId);
  if (current) return current;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = Promise.race([
    running,
    new Promise<void>(resolve => {
      timer = setTimeout(resolve, FIRST_SYNC_WAIT_MS);
    }),
  ]);
  waits.set(showId, wait);
  void running.then(() => {
    clearTimeout(timer);
    waits.delete(showId);
  });
  return wait;
}

/**
 * Waits out a show's first entries sync when one is running (MYK9-3643). Until that sync records
 * the show as saved, `getEntriesByShowFromReplication` checks the local rows against a download of
 * every entry, so a read made on each replica notice repeats the download the sync is already
 * making. Starts nothing, and never waits offline or for a show that has synced before.
 */
export async function waitForFirstShowSync(showId: string): Promise<void> {
  const running = replicatedEntriesTable.whenShowSyncSettles(showId);
  if (!running || !onlineManager.isOnline() || (await hasShowEntriesSynced(showId))) return;
  await boundedWait(showId, running);
}
