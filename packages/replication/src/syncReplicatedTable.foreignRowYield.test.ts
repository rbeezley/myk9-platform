import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReplicatedTable } from './core/ReplicatedTable';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import { shouldKeepNewerRow } from './core/downloadRowGuards';
import { configureRemoteCountCadence, resetRemoteCountCadenceForTests } from './remoteCountCadence';
import { MutationManager } from './MutationManager';
import { syncReplicatedTable, type SyncReplicatedTableAdapter } from './syncReplicatedTable';
import type { ReplicatedRow, SyncResult } from './types';

/**
 * MYK9-2507: a clean row another account left on the device, at a server
 * version above the server's, must yield to the server copy. Keeping it left
 * the scope foreign forever and the short-replica check failing 13 of 14.
 * Another account's UNSENT row (dirty, or queued) is still kept (MYK9-1148).
 */

interface LocalRow {
  id: string;
  showId: string;
  name: string;
}
interface RemoteRow extends LocalRow {
  version: number;
}

class OwnedTable extends ReplicatedTable<LocalRow> {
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
  protected resolveConflict(_local: LocalRow, remote: LocalRow): LocalRow {
    return remote;
  }
}

const remoteRows: RemoteRow[] = [
  { id: 'e1', showId: 'show-1', name: 'server-1', version: 10 },
  { id: 'e2', showId: 'show-1', name: 'server-2', version: 3 },
];

describe('a clean foreign row yields to the server copy (MYK9-2507)', () => {
  let table: OwnedTable;
  let tableName: string;
  let onFetch: () => Promise<void>;
  let countCalls: number;

  const adapter: SyncReplicatedTableAdapter<RemoteRow, LocalRow> = {
    fetchRemoteRows: async () => {
      await onFetch();
      return remoteRows;
    },
    getRemoteRowCount: async () => {
      countCalls++;
      return remoteRows.length;
    },
    getRemoteId: r => r.id,
    getRemoteUpdatedAt: () => undefined,
    toLocalRow: r => ({ id: r.id, showId: r.showId, name: r.name }),
    filterLocalRows: (rows, scope) => rows.filter(r => r.showId === scope.value),
    cleanupStaleRowsOnFullSync: true,
  };

  const patchStored = async (patch: Partial<ReplicatedRow<LocalRow>>) => {
    const db = await databaseManager.getDatabase(tableName);
    const stored = (await db.get(REPLICATION_STORES.REPLICATED_TABLES, [
      tableName,
      'e1',
    ])) as ReplicatedRow<LocalRow>;
    await db.put(REPLICATION_STORES.REPLICATED_TABLES, { ...stored, ...patch });
  };

  const queue = async (store: string) => {
    const db = await databaseManager.getDatabase(tableName);
    await db.put(store, {
      id: 'm1',
      tableName,
      rowId: 'e1',
      authUserId: 'user-a',
      operation: 'UPDATE',
      data: {},
      timestamp: 1,
      retries: 0,
      status: 'pending',
    });
  };

  beforeEach(async () => {
    await databaseManager.reset();
    onFetch = async () => {};
    countCalls = 0;
    resetRemoteCountCadenceForTests();
    tableName = `yield_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    table = new OwnedTable(tableName);
    const who = { current: 'user-a' as string | null };
    table.setMutationManager({
      resolveCurrentUserId: async () => who.current,
      getPendingMutationsForRow: async () => [],
      getFailedMutations: async () => [],
      rowRefetchers: { register: () => () => {} },
    } as unknown as MutationManager);
    // Account A holds both entries; e1 at v12, above the server's v10.
    await table.batchSet(
      [
        { id: 'e1', showId: 'show-1', name: 'stale-1' },
        { id: 'e2', showId: 'show-1', name: 'stale-2' },
      ],
      new Map([
        ['e1', 12],
        ['e2', 3],
      ]),
      'user-a'
    );
    who.current = 'user-b';
  });

  afterEach(async () => {
    resetRemoteCountCadenceForTests();
    await databaseManager.reset();
  });

  const fullSync = () =>
    syncReplicatedTable(table, adapter, { value: 'show-1' }, { forceFullSync: true });
  const stored = () => table.getReplicatedRowIncludingOtherAccounts('e1');

  it('writes the server copy as this account row, stamps the scope whole, short check passes', async () => {
    const result = await fullSync();

    expect(result.success).toBe(true);
    const row = await stored();
    expect(row?.serverVersion).toBe(10);
    expect(row?.ownerAuthUserId).toBe('user-b');
    expect(row?.data.name).toBe('server-1');
    const meta = await table.getSyncMetadata('show-1');
    expect(meta?.syncedByAuthUserId).toBe('user-b');
    expect((await table.getAllOrThrow()).map(r => r.id).sort()).toEqual(['e1', 'e2']);
  });

  it('heals when an incremental request escalates to a full sync (scope not stamped by this account)', async () => {
    const result = await syncReplicatedTable(table, adapter, { value: 'show-1' }, {});

    expect(result.success).toBe(true);
    expect((await stored())?.ownerAuthUserId).toBe('user-b');
    expect((await stored())?.serverVersion).toBe(10);
  });

  it('heals on a real incremental sync of a warm scope whose count is not due', async () => {
    // Account B completes a full sync, then a second account's copy of e1 comes
    // back at a version above the server's.
    await fullSync();
    await patchStored({ ownerAuthUserId: 'user-a', serverVersion: 12 });
    // A foreign row is counted by the server but not covered locally, so with a
    // consistent expected count the engine always escalates (next test). The
    // incremental write path is reachable only when the stored count was last
    // taken with the row absent; this pins that path's ownership change.
    await table.updateSyncMetadata({ expectedRemoteRows: 1 }, { scopeValue: 'show-1' });
    const countsBefore = countCalls;

    const result = await syncReplicatedTable(table, adapter, { value: 'show-1' }, {});

    expect(result.operation).toBe('incremental-sync');
    // The cadence skipped the count, so no short check ran on this pass.
    expect(countCalls).toBe(countsBefore);
    const row = await stored();
    expect(row?.ownerAuthUserId).toBe('user-b');
    expect(row?.serverVersion).toBe(10);
  });

  it('a due count on a scope holding a foreign row runs a full sync and the short check passes', async () => {
    // The server counts e1 too, and e1 is not this account's until healed, so
    // the replica reads short and the engine escalates instead of staying incremental.
    await fullSync();
    await patchStored({ ownerAuthUserId: 'user-a', serverVersion: 12 });
    configureRemoteCountCadence({ everyPass: true });
    const countsBefore = countCalls;

    const result = await syncReplicatedTable(table, adapter, { value: 'show-1' }, {});

    expect(result.operation).toBe('full-sync');
    expect(result.success).toBe(true);
    expect(countCalls).toBeGreaterThan(countsBefore);
    expect((await stored())?.ownerAuthUserId).toBe('user-b');
    expect((await table.getAllOrThrow()).map(r => r.id).sort()).toEqual(['e1', 'e2']);
  });

  it.each([
    ['equal', 12],
    ['newer', 14],
  ])(
    'keeps a foreign row with a failed mutation against an %s download',
    async (_label, version) => {
      await queue(REPLICATION_STORES.FAILED_MUTATIONS);
      await table.batchSet(
        [{ id: 'e1', showId: 'show-1', name: 'download' }],
        new Map([['e1', version]]),
        'user-b'
      );
      const row = await stored();
      expect(row?.ownerAuthUserId).toBe('user-a');
      expect(row?.serverVersion).toBe(12);
      expect(row?.data.name).toBe('stale-1');
    }
  );

  it('takes over a clean foreign row with an equal download', async () => {
    await table.batchSet(
      [{ id: 'e1', showId: 'show-1', name: 'download' }],
      new Map([['e1', 12]]),
      'user-b'
    );
    expect((await stored())?.ownerAuthUserId).toBe('user-b');
  });

  it('keeps a foreign row with no upload of its own when its version moved during the fetch', async () => {
    onFetch = () => patchStored({ serverVersion: 13 });
    await fullSync();
    const row = await stored();
    expect(row?.serverVersion).toBe(13);
    expect(row?.ownerAuthUserId).toBe('user-a');
  });

  it('keeps a dirty foreign row', async () => {
    await patchStored({ isDirty: true, syncStatus: 'pending' });
    await fullSync();
    const row = await stored();
    expect(row?.ownerAuthUserId).toBe('user-a');
    expect(row?.serverVersion).toBe(12);
  });

  it.each([
    ['pending', REPLICATION_STORES.PENDING_MUTATIONS],
    ['failed', REPLICATION_STORES.FAILED_MUTATIONS],
  ])('keeps a foreign row with a %s mutation queued', async (_label, store) => {
    await queue(store);
    await fullSync();
    const row = await stored();
    expect(row?.ownerAuthUserId).toBe('user-a');
    expect(row?.serverVersion).toBe(12);
    expect(row?.data.name).toBe('stale-1');
  });

  describe('a row with an acknowledged upload of its own', () => {
    beforeEach(async () => {
      await patchStored({ lastOwnUpload: { from: 11, to: 12 }, syncStatus: 'synced' });
    });

    it('yields on a full sync whose fetch saw the same version', async () => {
      await fullSync();
      expect((await stored())?.serverVersion).toBe(10);
      expect((await stored())?.ownerAuthUserId).toBe('user-b');
    });

    it('is kept when the version moved during the fetch', async () => {
      onFetch = () => patchStored({ serverVersion: 13, lastOwnUpload: { from: 12, to: 13 } });
      await fullSync();
      const row = await stored();
      expect(row?.serverVersion).toBe(13);
      expect(row?.ownerAuthUserId).toBe('user-a');
    });

    it('is kept where no fetch snapshot exists (an incremental write)', () => {
      const foreign = {
        ...({} as ReplicatedRow<LocalRow>),
        ownerAuthUserId: 'user-a',
        serverVersion: 12,
        syncStatus: 'synced',
        isDirty: false,
        lastOwnUpload: { from: 11, to: 12 },
      } as ReplicatedRow<LocalRow>;
      expect(shouldKeepNewerRow(foreign, 10, 'user-b', undefined, false)).toBe(true);
      expect(shouldKeepNewerRow(foreign, 10, 'user-b', 12, false)).toBe(false);
      expect(shouldKeepNewerRow(foreign, 10, 'user-b', 11, false)).toBe(true);
      // Queue state not asked: the guard holds.
      expect(shouldKeepNewerRow({ ...foreign, lastOwnUpload: undefined }, 10, 'user-b')).toBe(true);
    });
  });
});
