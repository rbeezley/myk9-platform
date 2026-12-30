import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import type { IDBPDatabase } from 'idb';
import { evictCleanCacheRows, setEvictionPlanner } from './quota-eviction';
import { DatabaseManager, REPLICATION_STORES } from './core/DatabaseManager';

const STORE = REPLICATION_STORES.REPLICATED_TABLES;

describe('quota eviction follows the planner', () => {
  let manager: DatabaseManager;
  let db: IDBPDatabase;

  beforeEach(async () => {
    manager = new DatabaseManager({}, `evict-plan-${Math.random().toString(36).slice(2)}`, 5);
    db = await manager.getDatabase('entries');
    setEvictionPlanner(() => row => {
      const rank = (row.data as { rank: number | null }).rank;
      return rank;
    });
  });
  afterEach(async () => {
    setEvictionPlanner(null);
    await manager.reset();
  });

  const put = (tableName: string, id: string, rank: number | null, lastAccessedAt: number) =>
    db.put(STORE, {
      tableName,
      id,
      data: { id, rank },
      version: 1,
      lastSyncedAt: 0,
      lastAccessedAt,
      isDirty: false,
      syncStatus: 'synced',
    });
  const ids = async () => (await db.getAll(STORE)).map(row => row.id).sort();

  it('takes the lowest rank first across tables, however recently it was read', async () => {
    await put('entries', 'kept', null, 0);
    await put('dogs', 'spare', 1, 1);
    await put('entries', 'over', 0, 1000);

    expect(await evictCleanCacheRows(db)).toBe(1);
    expect(await ids()).toEqual(['kept', 'spare']);
  });

  it('frees nothing rather than drop a kept row', async () => {
    await put('entries', 'kept', null, 0);

    expect(await evictCleanCacheRows(db)).toBe(0);
    expect(await ids()).toEqual(['kept']);
  });

  it('keeps the row being written and takes the share it is asked for', async () => {
    await put('entries', 'writing', 0, 0);
    await put('dogs', 'a', 0, 1);
    await put('dogs', 'b', 0, 2);

    expect(await evictCleanCacheRows(db, ['entries', 'writing'], 1)).toBe(2);
    expect(await ids()).toEqual(['writing']);
  });
});
