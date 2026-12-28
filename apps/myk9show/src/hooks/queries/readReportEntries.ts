import { onlineManager } from '@tanstack/react-query';
import {
  getEntriesByClass,
  getEntriesByShowFromReplication,
  getEntriesByTrial,
} from '@/services/database/entries';
import { ShowEntriesNotSyncedError } from '@/services/database/entries/requireShowEntriesSynced';
import { refreshShowEntriesForRead } from '@/services/database/entries/refreshShowEntriesForRead';
import { getHandlerPeopleHydrationRevision } from '@/services/database/entries/handlerHydration';
import type { ReportDbEntry } from '@/lib/reports/types';
import { hydrateReportEntries, type HydratedReportEntries } from './reportEntryHydration';

export interface ReadReportEntriesScope {
  showId: string;
  trialId: string | 'all';
  classId: string | 'all';
  /**
   * True when a replica notice asked for this read: the replica already holds the change, and
   * the bounded network refresh would itself write rows and notify again, forever.
   */
  replicaNoticed: boolean;
  /** MYK9-3646: the AKC results catalog is what will print, so read its JH # too. */
  catalogNumbers?: boolean;
}

/**
 * MYK9-3693: Reports and the printed sheets never print from the online fallback read. Those rows
 * carry no results and no left-before-acceptance flag, so a report built from them prints blank
 * results and can count money for an entry nobody accepted.
 */
export function syncedReportRows(read: { data: unknown; error: unknown }): ReportDbEntry[] {
  if (read.error) throw read.error;
  const rows = (read.data ?? []) as ReportDbEntry[];
  if (rows.some(row => row.online_read)) throw new ShowEntriesNotSyncedError();
  return rows;
}

/**
 * THE entry read behind Reports and the class card's printed-sheet fingerprint (MYK9-2103):
 * the scoped replica read, then `hydrateReportEntries`, replayed while handler people finish
 * hydrating mid-read (React Query can ignore an invalidation while the first fetch has no
 * cached data yet). One function, so the card and the PDF cannot disagree.
 */
export async function readReportEntries(
  scope: ReadReportEntriesScope
): Promise<HydratedReportEntries> {
  const { showId, trialId, classId, replicaNoticed, catalogNumbers = false } = scope;
  // Staff reports use the same replication-backed scoped reads as class reports. The exhibitor
  // show read resolves release visibility online and must mask raw cached scores when that
  // optional request is unavailable.
  const readRows = () => {
    if (classId !== 'all') return getEntriesByClass(classId);
    return trialId === 'all' ? getEntriesByShowFromReplication(showId) : getEntriesByTrial(trialId);
  };
  const readEntries = async (): Promise<HydratedReportEntries> =>
    hydrateReportEntries(syncedReportRows(await readRows()), { catalogNumbers });

  // Only synced rows may print, so every scope first gives an unsynced or partial cache the
  // chance to fill. Skipped when a replica notice asked for this read and offline, where it
  // can only fail -- or stall for its full deadline -- while Print waits on it.
  if (!replicaNoticed && onlineManager.isOnline()) await refreshShowEntriesForRead(showId);
  let revision = getHandlerPeopleHydrationRevision();
  let data = await readEntries();
  // If people completed during that fetch, replay the scoped read now; the authoritative person
  // rows are already persisted locally.
  while (getHandlerPeopleHydrationRevision() > revision) {
    revision = getHandlerPeopleHydrationRevision();
    data = await readEntries();
  }
  return data;
}
