import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReplicatedTable } from './ReplicatedTable';
import { databaseManager, REPLICATION_STORES } from './DatabaseManager';
import type { MutationManager } from '../MutationManager';
import type { PendingMutation, ReplicatedRow, SyncResult } from '../types';

/**
 * MYK9-2168 (Codex round 2): a table that starts keeping owners finds rows a
 * pre-upgrade build stored ownerless. An unsent edit among them is handed back
 * to the account whose queued mutation names it, so its author can read, rebase
 * and resolve it; a row another account (or a legacy mutation) also queued work
 * on stays ownerless.
 */
interface Row {
  id: string;
  name: string;
}

class OwnedTable extends ReplicatedTable<Row> {
  override usesAccountOwnedRows(): boolean {
    return true;
  }
  async sync(): Promise<SyncResult> {
    return {
      tableName: this.getTableName(),
      success: true,
      operation: 'incremental-sync',
      rowsAffected: 0,
      duration: 0,
    };
  }
  protected resolveConflict(_local: Row, remote: Row): Row {
    return remote;
  }
}

const mutation = (tableName: string, rowId: string, authUserId?: string): PendingMutation =>
  ({
    id: `m-${rowId}-${authUserId ?? 'legacy'}`,
    ...(authUserId ? { authUserId } : {}),
    tableName,
    operation: 'UPDATE',
    rowId,
    data: {},
    timestamp: Date.now(),
    retryCount: 0,
    status: 'pending',
  }) as unknown as PendingMutation;

describe('ownerless rows with queued work are adopted by their author (MYK9-2168)', () => {
  let table: OwnedTable;
  let tableName: string;

  async function putOwnerless(id: string) {
    const db = await databaseManager.getDatabase('test');
    const row = {
      tableName,
      id,
      data: { id, name: `edit ${id}` },
      version: 2,
      isDirty: true,
      syncStatus: 'pending',
      lastSyncedAt: 0,
      lastAccessedAt: 0,
      accessCount: 0,
    } as unknown as ReplicatedRow<Row>;
    await db.put(REPLICATION_STORES.REPLICATED_TABLES, row);
  }

  async function queue(m: PendingMutation, store: string = REPLICATION_STORES.PENDING_MUTATIONS) {
    const db = await databaseManager.getDatabase('test');
    await db.put(store, m);
  }

  beforeEach(async () => {
    await databaseManager.reset();
    tableName = `rows_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    table = new OwnedTable(tableName);
    table.setMutationManager({
      resolveCurrentUserId: async () => 'user-a',
      getPendingMutationsForTable: async (name: string) => {
        const db = await databaseManager.getDatabase('test');
        const all = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[];
        return all.filter(m => m.tableName === name && m.authUserId === 'user-a');
      },
      getFailedMutations: async () => {
        const db = await databaseManager.getDatabase('test');
        const all = (await db.getAll(REPLICATION_STORES.FAILED_MUTATIONS)) as PendingMutation[];
        return all.filter(m => m.authUserId === 'user-a');
      },
      getPendingMutationsForRow: async () => [],
      reconcilePendingMutationsForRow: async () => 0,
      rowRefetchers: { register: () => () => {} },
    } as unknown as MutationManager);
  });

  afterEach(async () => {
    await databaseManager.reset();
  });

  it('hands an ownerless row to the account whose pending or failed edit names it', async () => {
    await putOwnerless('pending-edit');
    await putOwnerless('failed-edit');
    await queue(mutation(tableName, 'pending-edit', 'user-a'));
    await queue(mutation(tableName, 'failed-edit', 'user-a'), REPLICATION_STORES.FAILED_MUTATIONS);
    expect(await table.get('pending-edit')).toBeNull();

    expect(await table.adoptOwnerlessRowsWithQueuedWork()).toBe(2);
    expect((await table.get('pending-edit'))?.name).toBe('edit pending-edit');
    expect((await table.get('failed-edit'))?.name).toBe('edit failed-edit');
  });

  it('leaves a row ownerless when another account or a legacy mutation also queued work on it', async () => {
    await putOwnerless('shared');
    await putOwnerless('legacy');
    await queue(mutation(tableName, 'shared', 'user-a'));
    await queue(mutation(tableName, 'shared', 'user-b'));
    await queue(mutation(tableName, 'legacy', 'user-a'));
    await queue(mutation(tableName, 'legacy'));

    expect(await table.adoptOwnerlessRowsWithQueuedWork()).toBe(0);
    expect(await table.get('shared')).toBeNull();
    expect(await table.get('legacy')).toBeNull();
  });

  it('never touches an ownerless row nobody queued work for, or a row already owned', async () => {
    await putOwnerless('cached');
    await table.set('mine', { id: 'mine', name: 'mine' }, true);
    await queue(mutation(tableName, 'mine', 'user-a'));

    expect(await table.adoptOwnerlessRowsWithQueuedWork()).toBe(0);
    expect(await table.get('cached')).toBeNull();
    expect((await table.get('mine'))?.name).toBe('mine');
  });
});
