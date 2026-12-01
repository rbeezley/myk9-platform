import type { ReplicatedTable } from './core/ReplicatedTable';
import type { SyncReplicatedTableAdapter, SyncScope } from './syncReplicatedTable.types';

/**
 * The sync engine's two reads of a scope's local rows.
 *
 * MYK9-774: both are OrThrow. A failed device read answered as [] would record
 * an empty scope as synced; a throw fails the sync instead.
 *
 * MYK9-2579: an adapter that declares `localScopeIndex` is read through the
 * show or trial index, so a device holding many shows does not scan them all.
 * Only for a concrete `scope.value`: an empty value means "all rows" to the
 * adapters (`classesTable.sync('')` is a real caller), which keeps the whole
 * table read. `filterLocalRows` stays as a post-filter after the indexed read.
 */
export function scopeReaders<TRemote, TLocal extends { id: string }>(
  table: ReplicatedTable<TLocal>,
  adapter: SyncReplicatedTableAdapter<TRemote, TLocal>,
  scope: SyncScope
): {
  getLocalRowsForScope: () => Promise<TLocal[]>;
  getAllRowsForScope: () => Promise<TLocal[]>;
} {
  const index = scope.value ? adapter.localScopeIndex : undefined;
  const post = (rows: TLocal[]) =>
    adapter.filterLocalRows ? adapter.filterLocalRows(rows, scope) : rows;

  return {
    getLocalRowsForScope: async () => {
      if (index && scope.value) {
        const rows =
          index === 'show'
            ? await table.getByShowOrThrow(scope.value)
            : await table.getByTrialOrThrow(scope.value);
        return post(rows);
      }
      return post(await table.getAllOrThrow(adapter.filterLocalRows ? undefined : scope.value));
    },
    /** Every row of the scope whoever owns it: only for the emptiness proof and the foreign-row read. */
    getAllRowsForScope: async () => {
      if (index && scope.value) {
        return post(await table.getByIndexOrThrowIncludingOtherAccounts(index, scope.value));
      }
      return post(
        await table.getAllOrThrowIncludingOtherAccounts(
          adapter.filterLocalRows ? undefined : scope.value
        )
      );
    },
  };
}
