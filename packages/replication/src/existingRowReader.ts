import type { ReplicatedTable } from './core/ReplicatedTable';
import type { ReplicatedRow } from './types';

/** Rows read from the device per readonly transaction while a sync download is applied. */
export const SYNC_READ_CHUNK = 200;

/**
 * The rows already on the device for a sync download, whoever owns them (MYK9-2578).
 * Each chunk of ids is one readonly transaction with no access-stat write, never two
 * transactions per row; a dirty row is read again just before use. Chunked so one long read cannot hold a score save's write for long.
 */
export function createExistingRowReader<T extends { id: string }>(
  table: ReplicatedTable<T>,
  ids: readonly string[]
): (index: number) => Promise<ReplicatedRow<T> | null> {
  let chunkStart = -SYNC_READ_CHUNK;
  let chunkRows = new Map<string, ReplicatedRow<T>>();
  return async index => {
    if (index >= chunkStart + SYNC_READ_CHUNK) {
      chunkStart = index;
      chunkRows = await table.getReplicatedRowsIncludingOtherAccounts(
        ids.slice(index, index + SYNC_READ_CHUNK)
      );
    }
    const row = chunkRows.get(ids[index]!) ?? null;
    if (!row?.isDirty) return row;
    // A dirty row may have been acknowledged since its chunk was read: reconcile
    // against its current state, never a stale dirty flag (plan-replication-sync-reads).
    const fresh = await table.getReplicatedRowsIncludingOtherAccounts([ids[index]!]);
    return fresh.get(ids[index]!) ?? null;
  };
}
