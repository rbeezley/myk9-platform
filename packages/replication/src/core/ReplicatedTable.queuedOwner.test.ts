import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReplicatedTable } from './ReplicatedTable';
import type { MutationManager } from '../MutationManager';
import type { PendingMutation, SyncResult } from '../types';

/**
 * MYK9-2168 (Codex round 2): a queued edit's row belongs to the account its
 * mutation was stamped with. Another tab can switch accounts between the stamp
 * and the row write; the row must not land under the new account, which could
 * then read an edit whose upload is held for its author.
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
  edit(id: string, name: string) {
    return this.writeAndQueue(id, { id, name }, { operation: 'UPDATE', payload: { id, name } });
  }
}

const who = { current: 'user-a' as string | null };
const stampAs = { current: 'user-a' };

describe('a queued edit is owned by its mutation author (MYK9-2168)', () => {
  let table: OwnedTable;

  beforeEach(async () => {
    const { databaseManager } = await import('./DatabaseManager');
    await databaseManager.reset();
    who.current = 'user-a';
    stampAs.current = 'user-a';
    table = new OwnedTable(`rows_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    table.setMutationManager({
      resolveCurrentUserId: async () => who.current,
      // The mutation is stamped for A; another tab signs B in right after.
      prepareMutation: async (tableName: string, operation: string, rowId: string) => {
        const mutation = {
          id: `m-${rowId}`,
          authUserId: stampAs.current,
          tableName,
          operation,
          rowId,
          data: {},
          timestamp: Date.now(),
          retryCount: 0,
          status: 'pending',
        } as unknown as PendingMutation;
        if (stampAs.current === 'user-a') who.current = 'user-b';
        return mutation;
      },
      getPendingMutationsForRow: async () => [],
      getFailedMutations: async () => [],
      reconcilePendingMutationsForRow: async () => 0,
      announceQueued: async () => undefined,
      requestUpload: () => undefined,
      rowRefetchers: { register: () => () => {} },
    } as unknown as MutationManager);
  });

  afterEach(async () => {
    const { databaseManager } = await import('./DatabaseManager');
    await databaseManager.reset();
  });

  it('stamps the row with the mutation author, not the account signed in at write time', async () => {
    await table.edit('r1', 'A private edit');

    const stored = await table.getReplicatedRowIncludingOtherAccounts('r1');
    expect(stored?.ownerAuthUserId).toBe('user-a');
    expect(await table.get('r1')).toBeNull(); // B reads nothing
    who.current = 'user-a';
    expect((await table.get('r1'))?.name).toBe('A private edit');
  });

  it("refuses an edit of A's row stamped for B, and saves nothing", async () => {
    who.current = 'user-a';
    await table.set('r2', { id: 'r2', name: "A's club" });
    const before = await table.getReplicatedRowIncludingOtherAccounts('r2');
    expect(before?.ownerAuthUserId).toBe('user-a');

    // The mutation is stamped for B: another tab switched before the stamp.
    stampAs.current = 'user-b';
    await expect(table.edit('r2', 'edited after the switch')).rejects.toThrow(/account changed/);

    const after = await table.getReplicatedRowIncludingOtherAccounts('r2');
    expect(after?.ownerAuthUserId).toBe('user-a');
    expect(after?.data.name).toBe("A's club");
    expect(after?.isDirty).toBe(false);
    const { databaseManager, REPLICATION_STORES } = await import('./DatabaseManager');
    const db = await databaseManager.getDatabase('test');
    const queued = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as { rowId: string }[];
    expect(queued.filter(m => m.rowId === 'r2')).toEqual([]);
  });
});
