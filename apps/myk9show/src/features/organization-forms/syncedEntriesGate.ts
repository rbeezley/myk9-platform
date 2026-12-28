import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';

import type { OfficialPdfReportConfig } from './officialPdfReports';

export const ENTRIES_NOT_SYNCED_MESSAGE =
  "This show's entries have not finished downloading to this device. Connect to the internet, wait a moment and try again.";

/** True when the form must not be built yet, because its rows could come from the online read. */
export async function lacksSyncedEntries(
  config: OfficialPdfReportConfig,
  showId: string | undefined
): Promise<boolean> {
  if (!config.needsSyncedEntries) return false;
  return !showId || !(await hasShowEntriesSynced(showId));
}
