/**
 * Finished shows saved on this device, and removing one to make room (MYK9-3783).
 *
 * Only closed shows are offered: the background sync already leaves a completed show's trials and
 * classes out (`pastShowsFilter`), so a removed one stays removed until it is opened. Only the
 * entries, trials and classes go; the other tables sync every show and would fetch theirs again.
 *
 * A show holding work that has not reached the server is never removed, and `deleteRowsIfClean`
 * keeps any row that gains such work between the check and the delete.
 */
import { databaseManager, REPLICATION_STORES, type PendingMutation } from '@myk9/replication';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { useOfflineScoringStore } from '@/store/offlineScoringStore';

export interface FinishedShow {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  hasUnsentChanges: boolean;
}

export type RemoveShowResult = 'removed' | 'unsent';

/** The show's rows on this device. A failed read throws: it must never look like "nothing". */
async function readShowRows(showId: string) {
  const [trials, entries] = await Promise.all([
    replicatedTrialsTable.getByShowOrThrow(showId),
    replicatedEntriesTable.getByShowOrThrow(showId),
  ]);
  const classes = (
    await Promise.all(trials.map(trial => replicatedClassesTable.getClassesByTrial(trial.id)))
  ).flat();
  return {
    trialIds: trials.map(row => row.id),
    classIds: classes.map(row => row.id),
    entryIds: entries.map(row => row.id),
  };
}

type ShowRows = Awaited<ReturnType<typeof readShowRows>>;

/** Every queued and refused change on this device, whichever account made it. */
async function readUnsentChanges(): Promise<PendingMutation[]> {
  const db = await databaseManager.getDatabase('MutationManager');
  const [pending, failed] = await Promise.all([
    db.getAll(REPLICATION_STORES.PENDING_MUTATIONS),
    db.getAll(REPLICATION_STORES.FAILED_MUTATIONS),
  ]);
  return [...pending, ...failed] as PendingMutation[];
}

async function holdsUnsentChanges(
  showId: string,
  rows: ShowRows,
  changes: readonly PendingMutation[]
): Promise<boolean> {
  // The older score queue does not say which show a score belongs to, so it holds every show.
  if (useOfflineScoringStore.getState().syncQueue.length > 0) return true;
  const ids = new Set([showId, ...rows.trialIds, ...rows.classIds, ...rows.entryIds]);
  // A new entry queued without a cached row is only tied to the show by what it carries.
  return changes.some(
    change =>
      change.showId === showId ||
      change.data?.show_id === showId ||
      change.data?.showId === showId ||
      ids.has(change.rowId)
  );
}

export async function listFinishedShowsOnDevice(): Promise<FinishedShow[]> {
  const [shows, changes] = await Promise.all([
    replicatedShowsTable.getAllShows(),
    readUnsentChanges(),
  ]);
  const listed: FinishedShow[] = [];
  for (const show of shows) {
    if (show.status !== 'completed') continue;
    const rows = await readShowRows(show.id);
    if (rows.trialIds.length === 0 && rows.entryIds.length === 0) continue;
    listed.push({
      id: show.id,
      name: show.name,
      startDate: show.startDate,
      endDate: show.endDate,
      hasUnsentChanges: await holdsUnsentChanges(show.id, rows, changes),
    });
  }
  return listed.sort((a, b) => b.startDate.localeCompare(a.startDate));
}

export async function removeShowFromDevice(showId: string): Promise<RemoveShowResult> {
  const rows = await readShowRows(showId);
  if (await holdsUnsentChanges(showId, rows, await readUnsentChanges())) return 'unsent';

  // Sync records first: stopping part way then costs one full download, never a short show.
  await replicatedEntriesTable.forgetSyncScopes([showId]);
  await replicatedClassesTable.forgetSyncScopes(rows.trialIds);
  await replicatedTrialsTable.forgetSyncScopes([showId]);

  const results = [
    await replicatedEntriesTable.deleteRowsIfClean(rows.entryIds),
    await replicatedClassesTable.deleteRowsIfClean(rows.classIds),
    await replicatedTrialsTable.deleteRowsIfClean(rows.trialIds),
  ];
  return results.some(result => result.kept.length > 0) ? 'unsent' : 'removed';
}
