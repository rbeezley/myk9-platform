import { unwrap, type IDBPDatabase } from 'idb';
import { REPLICATION_STORES } from './core/DatabaseManager';
import { isMutationEmpty, rebaseQueuedMutation, stripQueuedFields } from './mutation-queue-rewrite';
import type { PendingMutation, ReplicatedRow } from './types';

/**
 * MYK9-2357: answering a conflict changes two stores (the row and its queued writes) and both
 * changes must stand or fall on the same claim. `replicated_tables` and `pending_mutations` live
 * in one IndexedDB database, so one readwrite transaction covers both: a refused choice (the
 * claim no longer holds) leaves the queue and the row untouched, and an accepted one writes
 * both together.
 *
 * Everything that needs an await (the queue owner, the merged data) is settled by the caller
 * BEFORE this runs: an await on anything outside IndexedDB lets the transaction auto-commit.
 */
export type ConflictQueueEffect =
  /** Keep the other change: every queued write for the row goes (MYK9-1993). */
  | { kind: 'discard' }
  /** Keep my change: the queued writes lose server-won fields, then move to the server token. */
  | {
      kind: 'keep';
      serverVersion: number;
      rebuiltData: Record<string, unknown> | undefined;
      legacyOmittedKeysServerWins: readonly string[];
      dropFields: readonly string[];
    };

export interface ConflictCommit<T> {
  tableName: string;
  rowId: string;
  /** The queue owner, resolved beforehand. Absent means no queue to change. */
  authUserId?: string;
  queue?: ConflictQueueEffect;
  /** The claim check, run against the row inside the transaction. */
  holds: (row: ReplicatedRow<T> | undefined) => boolean;
  /** The released row, built from the row read inside the transaction. */
  release: (row: ReplicatedRow<T> | undefined) => ReplicatedRow<T> | undefined;
}

function changeQueue(
  queue: IDBObjectStore,
  all: PendingMutation[],
  commit: { tableName: string; rowId: string; authUserId: string },
  effect: ConflictQueueEffect
): void {
  const mine = all.filter(
    m =>
      m.tableName === commit.tableName &&
      m.rowId === commit.rowId &&
      m.authUserId === commit.authUserId
  );
  if (effect.kind === 'discard') {
    for (const m of mine) queue.delete(m.id);
    return;
  }
  for (const m of mine) {
    if (m.operation !== 'UPDATE') continue;
    const stripped =
      effect.dropFields.length > 0 ? stripQueuedFields(m, effect.dropFields) : undefined;
    if (stripped && isMutationEmpty(stripped)) {
      queue.delete(m.id);
      continue;
    }
    const base = stripped ?? m;
    const rebased = rebaseQueuedMutation(
      base,
      effect.serverVersion,
      effect.rebuiltData,
      effect.legacyOmittedKeysServerWins
    );
    const next = rebased ?? stripped;
    if (next) queue.put(next);
  }
}

/** @returns true when the claim held and both stores were written; false writes nothing. */
export async function commitConflictResolution<T>(
  db: IDBPDatabase,
  commit: ConflictCommit<T>
): Promise<boolean> {
  const stores = [REPLICATION_STORES.REPLICATED_TABLES, REPLICATION_STORES.PENDING_MUTATIONS];
  const tx = (unwrap(db) as IDBDatabase).transaction(stores, 'readwrite');
  const rows = tx.objectStore(REPLICATION_STORES.REPLICATED_TABLES);
  const queue = tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS);
  let applied = false;

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Conflict resolution transaction aborted'));

    const read = rows.get([commit.tableName, commit.rowId]);
    read.onsuccess = () => {
      const row = read.result as ReplicatedRow<T> | undefined;
      if (!commit.holds(row)) return;
      const next = commit.release(row);
      if (!next) return;
      applied = true;
      rows.put(next);
      const { authUserId, queue: effect } = commit;
      if (!effect || authUserId === undefined) return;
      const pending = queue.getAll();
      pending.onsuccess = () =>
        changeQueue(
          queue,
          pending.result as PendingMutation[],
          { tableName: commit.tableName, rowId: commit.rowId, authUserId },
          effect
        );
    };
  });
  return applied;
}
