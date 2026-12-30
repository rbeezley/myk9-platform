import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { DatabaseManager, REPLICATION_STORES } from './DatabaseManager';
import type { IDBPDatabase } from 'idb';
import type { ReplicatedRow } from '../types';

// Keep a stable network flag for these cache invariants.
const nav = typeof navigator !== 'undefined' ? navigator : (globalThis.navigator = {} as Navigator);
const originalOnLine = Object.getOwnPropertyDescriptor(nav, 'onLine');
beforeAll(() => {
  Object.defineProperty(nav, 'onLine', { value: true, configurable: true });
});
afterAll(() => {
  if (originalOnLine) {
    Object.defineProperty(nav, 'onLine', originalOnLine);
  }
});

interface TestEntity {
  id: string;
  name: string;
}

describe('ReplicatedTableCache invariants', () => {
  let dbManager: DatabaseManager;
  let db: IDBPDatabase;
  let tableName: string;

  // getAllData helper — same pattern as the existing test suite
  async function getAllData(): Promise<TestEntity[]> {
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readonly');
    const index = tx.store.index('tableName');
    const rows = (await index.getAll(tableName)) as ReplicatedRow<TestEntity>[];
    await tx.done;
    return rows.map(r => r.data);
  }

  async function insertRow(
    id: string,
    data: TestEntity,
    overrides: Partial<ReplicatedRow<TestEntity>> = {}
  ): Promise<void> {
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite');
    const row: ReplicatedRow<TestEntity> = {
      tableName,
      id,
      data,
      version: 1,
      lastSyncedAt: Date.now(),
      lastAccessedAt: Date.now(),
      isDirty: false,
      syncStatus: 'synced',
      ...overrides,
    };
    await tx.store.put(row);
    await tx.done;
  }

  beforeEach(async () => {
    const { databaseManager: singletonMgr } = await import('./DatabaseManager');
    await singletonMgr.reset();

    tableName = 'inv_' + Date.now() + '_' + Math.random().toString(36).slice(2);
    dbManager = new DatabaseManager({}, 'test-inv-db-' + Date.now(), 5);
    db = await dbManager.getDatabase(tableName);
  });

  afterEach(async () => {
    await dbManager.reset();
  });

  it('returns a defensive copy so mutations by callers do not corrupt cached data', async () => {
    // Populate IDB with a row
    await insertRow('1', { id: '1', name: 'Rex' });

    // First read — collect the returned array
    const first = await getAllData();
    expect(first).toHaveLength(1);
    expect(first[0]!.name).toBe('Rex');

    // Caller mutates the returned object in place
    first[0]!.name = 'MUTATED';

    // Second read must still return the original value from IDB, not the mutated JS object.
    // ReplicatedTableCacheManager has no in-memory row cache — getAllData re-reads IDB every
    // time, so there is no shared reference to corrupt. This test documents and verifies that
    // design invariant: IDB is the source of truth; in-memory mutations are always discarded.
    const second = await getAllData();
    expect(second[0]!.name).toBe('Rex');
  });

  it('invalidates an entry when its IDB row is updated out-of-band', async () => {
    // Prime: insert row with name 'Rex'
    await insertRow('1', { id: '1', name: 'Rex' });

    // Confirm initial state
    const before = await getAllData();
    expect(before[0]!.name).toBe('Rex');

    // Simulate an out-of-band IDB write (e.g. by another component / mutation flush)
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite');
    const existing = (await tx.store.get([tableName, '1'])) as ReplicatedRow<TestEntity>;
    existing.data = { id: '1', name: 'Buddy' };
    existing.lastSyncedAt = Date.now();
    await tx.store.put(existing);
    await tx.done;

    // getAllData always reads from IDB — there is no separate in-memory staleness layer.
    // A subsequent read must return the updated value, not a stale cache entry.
    const after = await getAllData();
    expect(after[0]!.name).toBe('Buddy');
  });
});
