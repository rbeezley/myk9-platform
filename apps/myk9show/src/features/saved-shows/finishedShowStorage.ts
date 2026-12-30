/**
 * Finished shows saved on this device, and removing one to make room (MYK9-3783).
 *
 * Only closed shows that ended before the automatic save's cutoff are offered: neither it nor the
 * background sync (`pastShowsFilter`) fetches one, so a removed show stays removed until opened. Only the
 * entries, trials and classes go; the other tables sync every show and would fetch theirs again.
 *
 * What may be removed is decided by `removeShowReplica`, in the same transaction that removes it.
 */
import {
  databaseManager,
  removeShowReplica,
  type ShowReplicaRemovalResult,
} from '@myk9/replication';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { useOfflineScoringStore } from '@/store/offlineScoringStore';
import { autoSaveCutoff } from '@/features/account-entry-read/autoSaveCutoff';

export interface FinishedShow {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  hasUnsentChanges: boolean;
}

type FinishedRow = { status?: unknown; endDate?: unknown };

/** Closed, and over for long enough that the automatic offline save will not bring it back. */
function isFinished({ status, endDate }: FinishedRow): boolean {
  return (
    status === 'completed' && typeof endDate === 'string' && endDate.slice(0, 10) < autoSaveCutoff()
  );
}

async function removeReplica(showId: string, dryRun: boolean): Promise<ShowReplicaRemovalResult> {
  // The older score queue does not say which show a score belongs to, so it holds every show.
  const oldQueueHolds = useOfflineScoringStore.getState().syncQueue.length > 0;
  const result = await removeShowReplica(await databaseManager.getDatabase('MutationManager'), {
    showId,
    showTable: replicatedShowsTable.getTableName(),
    isRemovable: show => isFinished(show as FinishedRow),
    trialTable: replicatedTrialsTable.getTableName(),
    byShow: [replicatedEntriesTable.getTableName(), replicatedTrialsTable.getTableName()],
    byTrial: [replicatedClassesTable.getTableName()],
    dryRun: dryRun || oldQueueHolds,
  });
  return oldQueueHolds && result === 'clean' ? 'unsent' : result;
}

export async function listFinishedShowsOnDevice(): Promise<FinishedShow[]> {
  const listed: FinishedShow[] = [];
  for (const show of await replicatedShowsTable.getAllShows()) {
    if (!isFinished(show)) continue;
    const state = await removeReplica(show.id, true);
    if (state !== 'clean' && state !== 'unsent') continue;
    listed.push({
      id: show.id,
      name: show.name,
      startDate: show.startDate,
      endDate: show.endDate,
      hasUnsentChanges: state === 'unsent',
    });
  }
  return listed.sort((a, b) => b.startDate.localeCompare(a.startDate));
}

export async function removeShowFromDevice(showId: string): Promise<ShowReplicaRemovalResult> {
  const result = await removeReplica(showId, false);
  if (result === 'removed') {
    await Promise.all(
      [replicatedEntriesTable, replicatedClassesTable, replicatedTrialsTable].map(table =>
        table.announceRemovedRows()
      )
    );
  }
  return result;
}
