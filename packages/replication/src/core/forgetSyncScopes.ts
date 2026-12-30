/**
 * Forget what a table knows about some scopes' syncs (MYK9-3783). Used when a scope's rows are
 * removed on purpose: with the watermark and server count gone, the next sync of that scope
 * fetches it whole instead of reading the gap as a short replica.
 */
import type { IDBPDatabase } from 'idb';
import type { SyncMetadata } from '../types';
import { REPLICATION_STORES } from './DatabaseManager';

export async function forgetSyncScopes(
  db: IDBPDatabase,
  tableName: string,
  scopeValues: Iterable<string>
): Promise<void> {
  const tx = db.transaction(REPLICATION_STORES.SYNC_METADATA, 'readwrite');
  const existing = (await tx.store.get(tableName)) as SyncMetadata | undefined;
  if (existing?.scopes) {
    const scopes = { ...existing.scopes };
    for (const value of scopeValues) delete scopes[value];
    await tx.store.put({ ...existing, scopes });
  }
  await tx.done;
}
