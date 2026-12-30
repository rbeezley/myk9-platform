import type { ReplicatedTable } from './core/ReplicatedTable';
import { isConflictSurfacingEnabled } from './conflictConfig';
import { reconcileDirtyRemoteRow } from './reconcileDirtyRemoteRow';
import type { SyncReplicatedTableAdapter } from './syncReplicatedTable';

/** The slice of a download adapter a single-row re-fetch needs. */
export type RowRefetchAdapter<TRemote, TLocal extends { id: string }> = Pick<
  SyncReplicatedTableAdapter<TRemote, TLocal>,
  | 'getRemoteId'
  | 'toLocalRow'
  | 'toRemoteRow'
  | 'mergeDirtyRow'
  | 'rebuildUpdatePayload'
  | 'dirtyRowComparePolicy'
  | 'isSnapshotBehindDevice'
> &
  Required<Pick<SyncReplicatedTableAdapter<TRemote, TLocal>, 'fetchRowsById'>>;

/**
 * Re-fetch rows by id and reconcile each one that is still dirty (MYK9-771).
 *
 * Called when a full-row UPDATE was rejected for a stale OCC token. The row's
 * token already matches the server after that rejection, so no incremental
 * sync will download it again; this fetches it directly and runs it through
 * the same dirty-row decision as a sync (`reconcileDirtyRemoteRow`):
 * stale token only → the queued write rebases and uploads on its next retry;
 * a same-field change → the row is marked for the user, the write untouched.
 *
 * Only rows that are dirty, not already in conflict, and carry a clean base to
 * diff against are fetched: without a base there is nothing to detect a
 * conflict against, and a conflicted row already waits on the user. A fetch
 * failure rejects; the caller drops it and the next rejection asks again.
 *
 * Callers run this under the `replication-upload` lock (RowRefetchRegistry),
 * so no upload or OCC rejection interleaves with the fetch-then-write.
 *
 * @returns the number of rows written.
 */
export async function refetchDirtyRowsById<TRemote, TLocal extends { id: string }>(
  table: ReplicatedTable<TLocal>,
  adapter: RowRefetchAdapter<TRemote, TLocal>,
  ids: readonly string[],
  options: { conflictSurfacingEnabled?: boolean } = {}
): Promise<number> {
  // OCC tokens exist only while surfacing is on; off, there is no stale token.
  if (!(options.conflictSurfacingEnabled ?? isConflictSurfacingEnabled())) return 0;

  const wanted: string[] = [];
  for (const id of new Set(ids.map(String))) {
    const row = await table.getReplicatedRow(id);
    if (row?.isDirty && row.syncStatus !== 'conflict' && row.baseData !== undefined) {
      wanted.push(id);
    }
  }
  if (wanted.length === 0) return 0;

  const remotes = await adapter.fetchRowsById(wanted);
  let changed = 0;
  for (const remote of remotes) {
    const id = String(adapter.getRemoteId(remote));
    if (!wanted.includes(id)) continue;
    // Re-read after the fetch: the write may have uploaded meanwhile.
    const existing = await table.getReplicatedRow(id);
    if (!existing?.isDirty || existing.baseData === undefined) continue;
    const remoteServerVersion = (remote as Record<string, unknown>).version;
    // A row with no version cannot carry an OCC token; nothing to rebase onto.
    if (typeof remoteServerVersion !== 'number') continue;
    const outcome = await reconcileDirtyRemoteRow(table, adapter, {
      id,
      existing: { ...existing, baseData: existing.baseData },
      remoteLocal: { ...adapter.toLocalRow(remote), id } as TLocal,
      remoteServerVersion,
    });
    if (outcome.changed) changed++;
  }
  return changed;
}

/**
 * Fetch one row for the Discard re-fetch (MYK9-1076), in local shape with its
 * server `version`. Undefined when the server no longer returns it.
 */
export async function fetchRowForDiscard<TRemote, TLocal extends { id: string }>(
  adapter: RowRefetchAdapter<TRemote, TLocal>,
  rowId: string
): Promise<{ data: TLocal; serverVersion: number | undefined } | undefined> {
  const remote = (await adapter.fetchRowsById([rowId])).find(
    row => String(adapter.getRemoteId(row)) === rowId
  );
  if (remote === undefined) return undefined;
  const version = (remote as Record<string, unknown>).version;
  return {
    data: { ...adapter.toLocalRow(remote), id: rowId } as TLocal,
    serverVersion: typeof version === 'number' ? version : undefined,
  };
}
