import { replicatedEntriesTable } from '@/services/replication';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';
import { logger } from '@/services/LoggingService';

/**
 * Might anyone be entered on this show? Read from the device, so it works offline. A show whose
 * entries never synced here, or a failed read, answers yes: asking once too often costs a tap,
 * not asking hides an entered show without a word (MYK9-3434).
 */
export async function showMayHaveEntries(showId: string): Promise<boolean> {
  try {
    const entries = await replicatedEntriesTable.getEntriesByShow(showId);
    if (entries.length > 0) return true;
    return !(await hasShowEntriesSynced(showId));
  } catch (error) {
    logger.warn('Could not check for entries before hiding a show', 'database', {
      showId,
      error: error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}
