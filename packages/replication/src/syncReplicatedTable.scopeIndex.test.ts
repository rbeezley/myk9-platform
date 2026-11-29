import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedTable } from './core/ReplicatedTable';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import { MutationManager } from './MutationManager';
import { syncReplicatedTable, type SyncReplicatedTableAdapter } from './syncReplicatedTable';
import { configureRemoteCountCadence, resetRemoteCountCadenceForTests } from './remoteCountCadence';
import type { ReplicatedRow, SyncResult } from './types';

/**
 * MYK9-2579: a scoped sync of an indexed adapter reads the show or trial index,
 * never the whole table. Reads are recorded by object store, index name and
 * transaction mode (the failed-mutation store also has a `tableName` index).
 */

interface LocalRow {
  id: string;
  showId: string;
  trialId: string;
  name: string;
  deletedAt?: string | null;
  _localOnly?: boolean;
}

class PlainTable extends ReplicatedTable<LocalRow> {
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

class OwnedTable extends PlainTable {
  override usesAccountOwnedRows(): boolean {
    return true;
  }
}

/** Entries mirror: a guarded (deleted) id is hidden from the present view. */
class HidingTable extends PlainTable {
  hidden = new Set<string>();
  protected override presentRows(rows: LocalRow[]): LocalRow[] {
    return rows.filter(r => !this.hidden.has(r.id));
  }
}

interface ReadRecord {
  store: string;
  index: string | null;
  mode: string;
  /** The key the read was bounded by (first argument), if any. */
  key?: unknown;
}

let reads: ReadRecord[] = [];
const originals: Array<() => void> = [];

function recordReads() {
  const wrap = (
    proto: object,
    method: string,
    describe: (self: never, args: unknown[]) => ReadRecord
  ) => {
    const original = (proto as Record<string, (...a: unknown[]) => unknown>)[method]!;
    (proto as Record<string, unknown>)[method] = function (this: never, ...args: unknown[]) {
      reads.push(describe(this, args));
      return original.apply(this, args);
    };
    originals.push(() => {
      (proto as Record<string, unknown>)[method] = original;
    });
  };
  for (const method of ['getAll', 'getAllKeys', 'openCursor', 'openKeyCursor']) {
    wrap(IDBIndex.prototype, method, (self: IDBIndex, args) => ({
      store: self.objectStore.name,
      index: self.name,
      mode: self.objectStore.transaction.mode,
      key: args[0],
    }));
  }
  for (const method of ['getAll', 'getAllKeys', 'openCursor']) {
    wrap(IDBObjectStore.prototype, method, (self: IDBObjectStore) => ({
      store: self.name,
      index: null,
      mode: self.transaction.mode,
    }));
  }
}

const wholeTable = (r: ReadRecord) =>
  r.store === REPLICATION_STORES.REPLICATED_TABLES && (r.index === 'tableName' || r.index === null);
const scopeReads = (index: string) =>
  reads.filter(r => r.store === REPLICATION_STORES.REPLICATED_TABLES && r.index === index);

const who = { current: 'user-a' as string | null };
const local = (id: string, showId: string, trialId: string, extra: Partial<LocalRow> = {}) => ({
  id,
  showId,
  trialId,
  name: id,
  ...extra,
});

function makeAdapter(
  kind: 'show' | 'trial',
  remote: () => LocalRow[],
  extra: Partial<SyncReplicatedTableAdapter<LocalRow, LocalRow>> = {}
): SyncReplicatedTableAdapter<LocalRow, LocalRow> {
  const key = kind === 'show' ? 'showId' : 'trialId';
  return {
    fetchRemoteRows: vi.fn(async ({ scope }) =>
      remote().filter(r => !scope.value || r[key] === scope.value)
    ),
    fetchRowsById: async () => [],
    getRemoteRowCount: async ({ scope }) =>
      remote().filter(r => !r.deletedAt && (!scope.value || r[key] === scope.value)).length,
    getRemoteId: r => r.id,
    getRemoteUpdatedAt: () => undefined,
    toLocalRow: r => r,
    filterLocalRows: (rows, scope) =>
      rows.filter(r => !r.deletedAt && (!scope.value || r[key] === scope.value)),
    localScopeIndex: kind,
    cleanupStaleRowsOnFullSync: true,
    ...extra,
  };
}

function wire(table: ReplicatedTable<LocalRow>) {
  // A write's debounced listener notification reads the whole table for its subscribers
  // (a UI read, not the sync's); keep it out of the sync's read counts.
  vi.spyOn(table, 'notifyListeners').mockResolvedValue(undefined);
  table.setMutationManager({
    resolveCurrentUserId: async () => who.current,
    getPendingMutationsForRow: async () => [],
    getFailedMutations: async () => [],
    rowRefetchers: { register: () => () => {} },
  } as unknown as MutationManager);
}

const newName = () => `scopeidx_${Date.now()}_${Math.random().toString(36).slice(2)}`;

describe('scoped sync reads through the scope index (MYK9-2579)', () => {
  beforeEach(async () => {
    await databaseManager.reset();
    who.current = 'user-a';
    resetRemoteCountCadenceForTests();
    reads = [];
  });
  afterEach(async () => {
    originals.splice(0).forEach(restore => restore());
    resetRemoteCountCadenceForTests();
    await databaseManager.reset();
  });

  const world = [
    local('a1', 'show-1', 'trial-1'),
    local('a2', 'show-1', 'trial-1'),
    local('b1', 'show-2', 'trial-2'),
    local('b2', 'show-2', 'trial-2'),
  ];

  it.each([
    ['show', 'tableName_showId', 'show-1', 'show-2'],
    ['trial', 'tableName_trialId', 'trial-1', 'trial-2'],
  ] as const)(
    'a steady-state %s-scoped sync makes no whole-table read, only index reads',
    async (kind, indexName, value, other) => {
      const table = new PlainTable(newName());
      wire(table);
      const adapter = makeAdapter(kind, () => world);
      const scope = { value };
      await syncReplicatedTable(table, adapter, scope, { forceFullSync: true });
      // The second scope is cached too, so an unbounded index read would return its rows.
      await syncReplicatedTable(table, adapter, { value: other }, { forceFullSync: true });
      expect((await table.getAllOrThrow()).length).toBe(4);

      reads = [];
      recordReads();
      const result = await syncReplicatedTable(table, adapter, scope);

      expect(result.success).toBe(true);
      expect(reads.filter(wholeTable)).toEqual([]);
      expect(scopeReads(indexName).length).toBeGreaterThan(0);
      expect(scopeReads(indexName).every(r => r.mode === 'readonly')).toBe(true);
      // Each indexed read is bounded to exactly this scope, not filtered after an unbounded read.
      for (const read of scopeReads(indexName)) {
        const range = read.key as IDBKeyRange;
        expect(range.lower).toEqual([table.getTableName(), value]);
        expect(range.upper).toEqual([table.getTableName(), value]);
      }
    }
  );

  it('the first sync of a table instance makes exactly one whole-table read: the repair', async () => {
    const table = new PlainTable(newName());
    wire(table);
    const adapter = makeAdapter('show', () => world);
    recordReads();

    await syncReplicatedTable(table, adapter, { value: 'show-1' }, { forceFullSync: true });
    reads = [];
    // Same instance, second pass: the repair does not repeat.
    await syncReplicatedTable(table, adapter, { value: 'show-1' });
    expect(reads.filter(wholeTable)).toEqual([]);

    const fresh = new PlainTable(table.getTableName());
    wire(fresh);
    reads = [];
    await syncReplicatedTable(fresh, adapter, { value: 'show-1' });
    expect(
      reads.filter(wholeTable).map(({ store, index, mode }) => ({ store, index, mode }))
    ).toEqual([
      { store: REPLICATION_STORES.REPLICATED_TABLES, index: 'tableName', mode: 'readonly' },
    ]);
  });

  it('a full sync with cleanup adds exactly two whole-table reads: one readonly, one readwrite', async () => {
    const table = new PlainTable(newName());
    wire(table);
    const adapter = makeAdapter('show', () => world);
    await syncReplicatedTable(table, adapter, { value: 'show-1' }, { forceFullSync: true });
    recordReads();

    const result = await syncReplicatedTable(
      table,
      adapter,
      { value: 'show-1' },
      { forceFullSync: true }
    );

    expect(result.operation).toBe('full-sync');
    expect(reads.filter(wholeTable).map(r => r.mode)).toEqual(['readonly', 'readwrite']);
  });

  it('an unscoped pass reads the whole table, covers both trials and treats neither as short', async () => {
    const table = new PlainTable(newName());
    wire(table);
    const adapter = makeAdapter('trial', () => world);
    await syncReplicatedTable(table, adapter, { value: 'trial-1' }, { forceFullSync: true });
    await syncReplicatedTable(table, adapter, { value: 'trial-2' }, { forceFullSync: true });
    configureRemoteCountCadence({ everyPass: true });
    recordReads();

    const result = await syncReplicatedTable(table, adapter, { value: '' });

    expect(result.success).toBe(true);
    expect(result.error).toBeUndefined();
    expect(reads.filter(wholeTable).length).toBeGreaterThan(0);
    expect(scopeReads('tableName_trialId')).toEqual([]);
    expect((await table.getAllOrThrow()).map(r => r.id).sort()).toEqual(['a1', 'a2', 'b1', 'b2']);
  });

  describe('coverage views match the whole-table reads', () => {
    const view = async (
      table: ReplicatedTable<LocalRow>,
      adapter: SyncReplicatedTableAdapter<LocalRow, LocalRow>,
      indexed: boolean
    ) => {
      const a = indexed ? adapter : { ...adapter, localScopeIndex: undefined };
      const scope = { value: 'show-1' };
      // Same readers the engine uses, reached through a probing sync-free import.
      const { scopeReaders } = await import('./syncScopeReads');
      const readers = scopeReaders(table, a, scope);
      return {
        local: (await readers.getLocalRowsForScope()).map(r => r.id).sort(),
        all: (await readers.getAllRowsForScope()).map(r => r.id).sort(),
      };
    };

    it('agree for a guarded entry, a retained tombstone and another account row', async () => {
      const table = new HidingTable(newName());
      table.usesAccountOwnedRows = () => true;
      wire(table);
      await table.batchSet(
        [
          local('e-guarded', 'show-1', 't'),
          local('e-live', 'show-1', 't'),
          local('e-tomb', 'show-1', 't', { deletedAt: '2026-01-01' }),
          local('e-other-show', 'show-2', 't'),
        ],
        undefined,
        'user-a'
      );
      await table.batchSet([local('e-foreign', 'show-1', 't')], undefined, 'user-b');
      table.hidden.add('e-guarded');
      const adapter = makeAdapter('show', () => []);

      const indexed = await view(table, adapter, true);
      const whole = await view(table, adapter, false);

      expect(indexed).toEqual(whole);
      // Guarded hidden by presentRows, tombstone dropped by filterLocalRows, foreign not mine.
      expect(indexed.local).toEqual(['e-live']);
      expect(indexed.all).toEqual(['e-foreign', 'e-live']);
    });
  });

  it('a failed device read still throws through the index path (MYK9-774)', async () => {
    const table = new PlainTable(newName());
    wire(table);
    const adapter = makeAdapter('show', () => world);
    await syncReplicatedTable(table, adapter, { value: 'show-1' }, { forceFullSync: true });
    const spy = vi.spyOn(table, 'getByShowWithStatus').mockResolvedValue({
      ok: false,
      rows: [],
      error: new Error('idb down'),
    });

    const result = await syncReplicatedTable(table, adapter, { value: 'show-1' });

    expect(spy).toHaveBeenCalled();
    expect(result.success).toBe(false);
  });

  describe('emptiness proof', () => {
    const emptyAdapter = (verify: () => Promise<boolean>) =>
      makeAdapter('show', () => [], { verifyScopeEmpty: verify });

    it("includes another account's rows: a zero-row answer over them is not proven", async () => {
      const table = new OwnedTable(newName());
      wire(table);
      await table.batchSet([local('x1', 'show-1', 't')], undefined, 'user-b');
      const verify = vi.fn(async () => false);

      await syncReplicatedTable(
        table,
        emptyAdapter(verify),
        { value: 'show-1' },
        { forceFullSync: true }
      );

      expect(verify).toHaveBeenCalled();
      expect(await table.getReplicatedRowIncludingOtherAccounts('x1')).toBeDefined();
    });

    it('does not delete a row another pass cached between the first read and an empty answer', async () => {
      const table = new PlainTable(newName());
      wire(table);
      const verify = vi.fn(async () => false);
      const adapter = emptyAdapter(verify);
      const original = adapter.fetchRemoteRows;
      adapter.fetchRemoteRows = async ctx => {
        // A concurrent sync fills the scope after the engine's first read.
        await table.batchSet([local('late', 'show-1', 't')]);
        return original(ctx);
      };
      configureRemoteCountCadence({ everyPass: true });
      // The server counts none and the fetch answers none: cleanup is eligible.
      adapter.getRemoteRowCount = async () => 0;

      await syncReplicatedTable(table, adapter, { value: 'show-1' }, { forceFullSync: true });

      expect(verify).toHaveBeenCalled();
      expect(await table.get('late')).toBeDefined();
    });
  });

  it('every row written by the sync lands in the index it declares', async () => {
    const table = new PlainTable(newName());
    wire(table);
    await syncReplicatedTable(
      table,
      makeAdapter('trial', () => world),
      { value: 'trial-1' },
      { forceFullSync: true }
    );
    const db = await databaseManager.getDatabase(table.getTableName());
    const stored = (await db.getAllFromIndex(
      REPLICATION_STORES.REPLICATED_TABLES,
      'tableName_trialId',
      IDBKeyRange.only([table.getTableName(), 'trial-1'])
    )) as ReplicatedRow<LocalRow>[];
    expect(stored.map(r => r.id).sort()).toEqual(['a1', 'a2']);
  });
});
