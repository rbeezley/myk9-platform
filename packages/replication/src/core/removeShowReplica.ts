/**
 * Remove one show's rows from the replica, all of them or none (MYK9-3783).
 *
 * One transaction reads the show row, every account's rows for the show and both mutation queues,
 * so nothing can be saved, queued or reopened between the check and the delete. Any dirty or
 * local-only row, or any queued or refused change that belongs to the show (or that cannot be
 * tied to a show at all), keeps everything.
 *
 * The removed scopes' sync records go with the rows, so the next sync of one fetches it whole
 * instead of reading the gap as a short replica.
 */
import type { IDBPDatabase } from 'idb';
import type { PendingMutation, ReplicatedRow, SyncMetadata } from '../types';
import { REPLICATION_STORES, SHOW_ID_INDEX, TRIAL_ID_INDEX } from './DatabaseManager';

export interface ShowReplicaRemoval {
  showId: string;
  /** The table holding the show row, and whether that row lets the show be removed. */
  showTable: string;
  isRemovable: (show: unknown) => boolean;
  /** The table holding the show's trials; its rows name the trials of `byTrial`. */
  trialTable: string;
  /** Tables whose rows carry the show id (the trial table among them). */
  byShow: readonly string[];
  /** Tables whose rows carry only a trial id. */
  byTrial: readonly string[];
  /** Answer what would happen and change nothing. */
  dryRun?: boolean;
}

/** `clean` is a dry run's answer for a show that would be removed. */
export type ShowReplicaRemovalResult = 'removed' | 'clean' | 'unsent' | 'not-removable' | 'empty';

export async function removeShowReplica(
  db: IDBPDatabase,
  removal: ShowReplicaRemoval
): Promise<ShowReplicaRemovalResult> {
  const { showId, showTable, trialTable, byShow, byTrial } = removal;
  const tx = db.transaction(
    [
      REPLICATION_STORES.REPLICATED_TABLES,
      REPLICATION_STORES.PENDING_MUTATIONS,
      REPLICATION_STORES.FAILED_MUTATIONS,
      REPLICATION_STORES.SYNC_METADATA,
    ],
    removal.dryRun ? 'readonly' : 'readwrite'
  );
  const store = tx.objectStore(REPLICATION_STORES.REPLICATED_TABLES);
  const finish = async (result: ShowReplicaRemovalResult) => {
    await tx.done;
    return result;
  };

  const show = (await store.get([showTable, showId])) as ReplicatedRow<unknown> | undefined;
  if (!show || !removal.isRemovable(show.data)) return finish('not-removable');

  const rows: ReplicatedRow<unknown>[] = [];
  const read = async (index: string, tableName: string, value: string) => {
    const range = IDBKeyRange.only([tableName, value]);
    rows.push(...((await store.index(index).getAll(range)) as ReplicatedRow<unknown>[]));
  };
  for (const tableName of byShow) await read(SHOW_ID_INDEX, tableName, showId);
  const trialIds = rows.filter(row => row.tableName === trialTable).map(row => row.id);
  for (const tableName of byTrial) {
    for (const trialId of trialIds) await read(TRIAL_ID_INDEX, tableName, trialId);
  }
  if (rows.length === 0) return finish('empty');

  const localOnly = (row: ReplicatedRow<unknown>) =>
    (row.data as { _localOnly?: unknown } | null)?._localOnly === true;
  if (rows.some(row => row.isDirty || localOnly(row))) return finish('unsent');

  const changes = [
    ...((await tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS).getAll()) as PendingMutation[]),
    ...((await tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS).getAll()) as PendingMutation[]),
  ];
  const ids = new Set([showId, ...rows.map(row => row.id)]);
  const tables = [...byShow, ...byTrial];
  for (const change of changes) {
    const named = change.showId ?? change.data?.['show_id'] ?? change.data?.['showId'];
    if (named === showId || ids.has(change.rowId)) return finish('unsent');
    // No show named and no saved row to ask: it could be this show's.
    if (!named && tables.includes(change.tableName)) {
      if (!(await store.get([change.tableName, change.rowId]))) return finish('unsent');
    }
  }
  if (removal.dryRun) return finish('clean');

  for (const row of rows) await store.delete!([row.tableName, row.id]);
  const metadata = tx.objectStore(REPLICATION_STORES.SYNC_METADATA);
  for (const tableName of tables) {
    const existing = (await metadata.get(tableName)) as SyncMetadata | undefined;
    if (!existing?.scopes) continue;
    const scopes = { ...existing.scopes };
    for (const scope of [showId, ...trialIds]) delete scopes[scope];
    await metadata.put!({ ...existing, scopes });
  }
  return finish('removed');
}
