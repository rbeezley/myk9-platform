import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedTable } from './core/ReplicatedTable';
import { databaseManager } from './core/DatabaseManager';
import { MutationManager } from './MutationManager';
import { syncReplicatedTable, type SyncReplicatedTableAdapter } from './syncReplicatedTable';
import { resetRemoteCountCadenceForTests } from './remoteCountCadence';
import type { SyncResult } from './types';

/**
 * MYK9-2578: a sync downloading N rows must not open IndexedDB transactions per
 * row, and must not take a readwrite one only to bump access stats: a judge's
 * score save queues behind every readwrite transaction on the shared store.
 */

interface LocalRow {
  id: string;
  showId: string;
  name: string;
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

const makeRows = (n: number): LocalRow[] =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}`, showId: 'show-1', name: `row ${i}` }));

const adapterFor = (rows: LocalRow[]): SyncReplicatedTableAdapter<LocalRow, LocalRow> => ({
  fetchRemoteRows: vi.fn(async () => rows),
  fetchRowsById: async () => [],
  getRemoteRowCount: async () => rows.length,
  getRemoteId: r => r.id,
  getRemoteUpdatedAt: () => undefined,
  toLocalRow: r => r,
  filterLocalRows: r => r,
  localScopeIndex: 'show',
  cleanupStaleRowsOnFullSync: true,
});

const newName = () => `txcount_${Date.now()}_${Math.random().toString(36).slice(2)}`;

let modes: string[] = [];
let restore: (() => void) | undefined;

function countTransactions() {
  const original = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (
    this: IDBDatabase,
    ...args: Parameters<IDBDatabase['transaction']>
  ) {
    modes.push(args[1] ?? 'readonly');
    return original.apply(this, args);
  } as IDBDatabase['transaction'];
  restore = () => {
    IDBDatabase.prototype.transaction = original;
  };
}

async function syncOf(n: number, warm: boolean) {
  const table = new PlainTable(newName());
  vi.spyOn(table, 'notifyListeners').mockResolvedValue(undefined);
  table.setMutationManager({
    resolveCurrentUserId: async () => 'user-a',
    getPendingMutationsForRow: async () => [],
    getFailedMutations: async () => [],
    rowRefetchers: { register: () => () => {} },
  } as unknown as MutationManager);
  const rows = makeRows(n);
  const adapter = adapterFor(rows);
  if (warm) await syncReplicatedTable(table, adapter, { value: 'show-1' }, { forceFullSync: true });
  modes = [];
  countTransactions();
  const result = await syncReplicatedTable(
    table,
    adapter,
    { value: 'show-1' },
    {
      forceFullSync: true,
    }
  );
  restore?.();
  expect(result.success).toBe(true);
  return { readwrite: modes.filter(m => m === 'readwrite').length, total: modes.length, table };
}

describe('sync download transaction count (MYK9-2578)', () => {
  beforeEach(async () => {
    await databaseManager.reset();
    resetRemoteCountCadenceForTests();
  });
  afterEach(async () => {
    restore?.();
    resetRemoteCountCadenceForTests();
    await databaseManager.reset();
  });

  it.each([true, false])('does not grow with the row count (warm replica: %s)', async warm => {
    const small = await syncOf(60, warm);
    await databaseManager.reset();
    const large = await syncOf(600, warm);

    // 10x the rows may cost a few more chunked reads, never two transactions per row.
    expect(large.total - small.total).toBeLessThan(20);
    expect(large.readwrite).toBe(small.readwrite);
  });

  it('a sync of 600 rows takes no per-row readwrite transaction', async () => {
    const { readwrite } = await syncOf(600, true);
    expect(readwrite).toBeLessThan(10);
  });

  it("a sync's lookups leave the access stats alone", async () => {
    const { table } = await syncOf(5, true);
    const row = await table.getReplicatedRowIncludingOtherAccounts('r0');
    // Only this read (below) may bump the stats, never the sync itself.
    expect(row?.accessCount ?? 0).toBeLessThanOrEqual(1);
  });
});
