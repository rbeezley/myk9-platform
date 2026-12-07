import type { IDBPDatabase } from 'idb';
import { REPLICATION_STORES } from './DatabaseManager';
import type { ReplicatedRow } from '../types';

/**
 * Many stored rows by id in ONE readonly transaction (MYK9-2578). A sync reads
 * the rows it is about to overwrite; that is not a user reading a row, so it
 * never bumps the eviction access stats, and a readonly transaction never
 * queues a judge's score save behind it the way a readwrite one does.
 */
export async function readRowsReadonly<T>(
  db: IDBPDatabase,
  tableName: string,
  ids: readonly string[]
): Promise<Map<string, ReplicatedRow<T>>> {
  const found = new Map<string, ReplicatedRow<T>>();
  if (ids.length === 0) return found;
  const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readonly');
  const rows = await Promise.all(
    ids.map(id => tx.store.get([tableName, String(id)]) as Promise<ReplicatedRow<T> | undefined>)
  );
  await tx.done;
  rows.forEach((row, i) => {
    if (row) found.set(String(ids[i]), row);
  });
  return found;
}
