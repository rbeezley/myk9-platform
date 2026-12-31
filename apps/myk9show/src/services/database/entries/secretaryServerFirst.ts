/**
 * MYK9-3860: on a device that has never saved a show, show the server's entries while the save
 * runs, instead of after it. The save on a new device waits behind every other first download, so
 * the screen sat empty for seconds after the server had already answered.
 *
 * Only ever an answer for an EMPTY device copy: any saved row, queued write or queued delete for
 * the show means the device may be ahead of the server, and the normal read decides.
 */
import { DEFAULT_TIMEOUT_MS, withTimeout } from '@myk9/core';
import { logger } from '@/services/LoggingService';
import { isServerReachableNow } from '@/lib/serverReachability';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';
import { getScopeOwnership } from '@/services/replication/scopeAccountStamp';
import { postgrestGetSecretaryEntriesForShow } from './secretaryPostgrest';
import { hydrateSecretaryEntriesForShow } from './secretaryReadHydration';
import type { SecretaryEntry } from './secretaryTypes';

/** One save per show at a time, however many reads ask while it runs. */
const saving = new Map<string, Promise<void>>();

function saveToDevice(showId: string, startTime: number, onSaved: () => void): void {
  if (saving.has(showId)) return;
  const save = (async () => {
    await hydrateSecretaryEntriesForShow(showId, startTime);
    // A failed save stays quiet: telling the screen to read again would just repeat it.
    if (await hasShowEntriesSynced(showId)) onSaved();
  })()
    .catch((error: unknown) => {
      logger.warn('Saving show entries to this device failed', 'database', { showId, error });
    })
    .finally(() => saving.delete(showId));
  saving.set(showId, save);
}

/** True only when this device holds nothing of the show: never synced, no rows, no queued work. */
async function deviceCopyIsEmpty(showId: string): Promise<boolean> {
  if ((await getScopeOwnership(replicatedEntriesTable, showId)) !== 'never-synced') return false;
  const rows = await replicatedEntriesTable.getEntriesByShow(showId);
  return rows.length === 0 && !(await replicatedEntriesTable.hasPendingWritesForShow(showId));
}

/**
 * The server's entries for a show this device has not saved yet, with the save started behind
 * them; `onDeviceCopySaved` runs once it lands. `null` means "read the normal way": offline, a
 * device copy that holds anything, a server answer that is empty, late or failed.
 */
export async function readServerEntriesWhileSaving(
  showId: string,
  startTime: number,
  onDeviceCopySaved: () => void
): Promise<SecretaryEntry[] | null> {
  if (navigator.onLine === false || !isServerReachableNow()) return null;
  try {
    // Sync metadata only, so a saved show pays nothing here.
    if ((await getScopeOwnership(replicatedEntriesTable, showId)) !== 'never-synced') return null;
    const server = withTimeout(
      postgrestGetSecretaryEntriesForShow(showId, startTime, 'get_entries_for_show_first_open'),
      DEFAULT_TIMEOUT_MS,
      'First-open entries read'
    );
    // The save starts now, beside the read, so a slow connection does not delay it.
    saveToDevice(showId, startTime, onDeviceCopySaved);
    const { data } = await server;
    // Checked after the answer: a write made while it was on its way must win.
    if (data.length === 0 || !(await deviceCopyIsEmpty(showId))) return null;
    return data;
  } catch (error) {
    logger.warn('First-open entries read failed; reading the normal way', 'database', {
      showId,
      error,
    });
    return null;
  }
}
