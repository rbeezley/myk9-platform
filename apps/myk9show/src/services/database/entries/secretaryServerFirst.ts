/**
 * MYK9-3860: on a device that has never saved a show, show the server's entries while the save
 * runs, instead of after it. The save on a new device waits behind every other first download, so
 * the screen sat empty for seconds after the server had already answered.
 *
 * Whichever can answer first does: the server's list, or the finished device copy. The server's
 * list is used only while this device holds no unsaved write for the show.
 */
import { DEFAULT_TIMEOUT_MS, withTimeout } from '@myk9/core';
import { logger } from '@/services/LoggingService';
import { isServerReachableNow } from '@/lib/serverReachability';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { hasUnsavedLocalEntryWrites } from '@/services/replication/entriesShowSyncState';
import { getScopeOwnership } from '@/services/replication/scopeAccountStamp';
import { postgrestGetSecretaryEntriesForShow } from './secretaryPostgrest';
import { hydrateSecretaryEntriesForShow } from './secretaryReadHydration';
import type { SecretaryEntry } from './secretaryTypes';

type Save = Promise<SecretaryEntry[] | null>;

/** One save per show at a time, however many reads ask while it runs. */
const saving = new Map<string, Save>();
/** Saves that did not land, per show: a few retries, then the normal read takes over. */
const failedSaves = new Map<string, number>();
const MAX_SERVER_FIRST_SAVES = 3;

/** Saves the show to this device; `null` when its entries, trials or classes did not all land. */
function saveToDevice(showId: string, startTime: number): Save {
  const running = saving.get(showId);
  if (running) return running;
  const save = hydrateSecretaryEntriesForShow(showId, startTime)
    .catch((error: unknown) => {
      logger.warn('Saving show entries to this device failed', 'database', { showId, error });
      return null;
    })
    .then(rows => {
      if (rows) failedSaves.delete(showId);
      else failedSaves.set(showId, (failedSaves.get(showId) ?? 0) + 1);
      return rows;
    })
    .finally(() => saving.delete(showId));
  saving.set(showId, save);
  return save;
}

/**
 * A show this device has not finished saving: never synced, saving now, or a recent save failed.
 * A part-saved show reads as `owned`, with rows that may have no trial or class names yet.
 */
async function isStillToSave(showId: string): Promise<boolean> {
  // Sync metadata only, so a saved show pays nothing here.
  const ownership = await getScopeOwnership(replicatedEntriesTable, showId);
  if (ownership === 'never-synced') return true;
  if (ownership !== 'owned') return false;
  const failures = failedSaves.get(showId) ?? 0;
  return saving.has(showId) || (failures > 0 && failures < MAX_SERVER_FIRST_SAVES);
}

async function readServer(showId: string, startTime: number): Promise<SecretaryEntry[] | null> {
  const { data } = await withTimeout(
    postgrestGetSecretaryEntriesForShow(showId, startTime, 'get_entries_for_show_first_open'),
    DEFAULT_TIMEOUT_MS,
    'First-open entries read'
  );
  // Checked after the answer: a write made while it was on its way must win.
  if (data.length === 0 || (await hasUnsavedLocalEntryWrites(showId))) return null;
  return data;
}

/**
 * The entries of a show this device has not finished saving, with the save started behind them;
 * `onDeviceCopySaved` runs once it lands after a server answer. `null` means "read the normal
 * way": offline, a saved show, an unsaved write, or a server answer that is empty, late or failed.
 */
export async function readServerEntriesWhileSaving(
  showId: string,
  startTime: number,
  onDeviceCopySaved: () => void
): Promise<SecretaryEntry[] | null> {
  if (navigator.onLine === false || !isServerReachableNow()) return null;
  try {
    if (!(await isStillToSave(showId))) return null;
    // The save starts beside the server read, so a slow connection does not delay it.
    const save = saveToDevice(showId, startTime);
    const answer = await new Promise<{ rows: SecretaryEntry[] | null; fromServer: boolean }>(
      (resolve, reject) => {
        // A finished save is the whole show: no reason to go on waiting for the server.
        void save.then(rows => rows && resolve({ rows, fromServer: false }));
        readServer(showId, startTime).then(rows => resolve({ rows, fromServer: true }), reject);
      }
    );
    if (answer.fromServer && answer.rows) {
      void save.then(saved => saved && onDeviceCopySaved());
    }
    return answer.rows;
  } catch (error) {
    logger.warn('First-open entries read failed; reading the normal way', 'database', {
      showId,
      error,
    });
    return null;
  }
}
