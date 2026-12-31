/**
 * MYK9-3860: on a device that has never saved a show, the normal entries read waits behind every
 * other first download, so the screen sat empty for seconds after the server had already answered.
 * This is a preview of the server's list to show meanwhile. It saves nothing and replaces nothing:
 * the normal read runs beside it and takes over as soon as it answers.
 */
import { DEFAULT_TIMEOUT_MS, withTimeout } from '@myk9/core';
import { isServerReachableNow } from '@/lib/serverReachability';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { hasUnsavedLocalEntryWrites } from '@/services/replication/entriesShowSyncState';
import { getScopeOwnership } from '@/services/replication/scopeAccountStamp';
import { markSupersededOffers } from '@/services/entryDisplay/supersededOffer';
import { postgrestGetSecretaryEntriesForShow } from './secretaryPostgrest';
import type { SecretaryEntry } from './secretaryTypes';

/**
 * The server's entries for a show this device has never saved. `null` means there is nothing to
 * preview: offline, a show already on the device, or an empty server answer. Throws when the read
 * fails or this device holds a write the server answer may not include, so a preview already on
 * screen is kept rather than cleared.
 */
export async function readFirstOpenEntries(showId: string): Promise<SecretaryEntry[] | null> {
  if (navigator.onLine === false || !isServerReachableNow()) return null;
  // Sync metadata only, so a saved show pays nothing here.
  if ((await getScopeOwnership(replicatedEntriesTable, showId)) !== 'never-synced') return null;
  const { data } = await withTimeout(
    postgrestGetSecretaryEntriesForShow(showId, Date.now(), 'get_entries_for_show_first_open'),
    DEFAULT_TIMEOUT_MS,
    'First-open entries read'
  );
  // Checked after the answer: a write made while it was on its way must not be drawn over.
  if (await hasUnsavedLocalEntryWrites(showId)) {
    throw new Error('This device has an unsaved entry change the preview may not include');
  }
  // Marked as the normal read marks them, so a replaced offer is not listed twice.
  return data.length > 0 ? markSupersededOffers(data) : null;
}
