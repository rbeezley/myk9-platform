import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import { MutationQueueStore } from './MutationQueueStore';
import type { PendingMutation } from './types';

const OWNER = 'restamp-owner';
const OTHER_OWNER = 'restamp-other-owner';

/**
 * MYK9-2946. Restamping the queued versions after an acknowledgement read the whole
 * pending store each time, so draining N writes cost N²/2 record reads. It now reads
 * only the acknowledged row's writes through the tableName_rowId index.
 */
describe('updateMutationServerVersions reads only the acknowledged row (MYK9-2946)', () => {
  let tableName: string;
  const store = new MutationQueueStore({
    log: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  });

  beforeEach(async () => {
    await databaseManager.reset();
    tableName = `entries_${crypto.randomUUID()}`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await databaseManager.reset();
  });

  function queued(id: string, rowId: string, authUserId = OWNER): PendingMutation {
    return {
      id,
      authUserId,
      tableName,
      operation: 'UPDATE',
      rowId,
      data: { id: rowId },
      explicitDataKeys: ['id'],
      timestamp: Date.now(),
      retries: 0,
      status: 'pending',
      serverVersion: 1,
    };
  }

  async function put(...mutations: PendingMutation[]) {
    const db = await databaseManager.getDatabase('test');
    for (const mutation of mutations) await db.put(REPLICATION_STORES.PENDING_MUTATIONS, mutation);
    return db;
  }

  async function versions(): Promise<Record<string, number | undefined>> {
    const db = await databaseManager.getDatabase('test');
    const all = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[];
    return Object.fromEntries(
      all.filter(m => m.tableName === tableName).map(m => [m.id, m.serverVersion])
    );
  }

  it('restamps every edit on the row for the owner, and nothing else', async () => {
    await put(
      queued('a1', 'row-1'),
      queued('a2', 'row-1'),
      queued('other-owner', 'row-1', OTHER_OWNER),
      queued('other-row', 'row-2')
    );

    expect(await store.updateMutationServerVersions(tableName, 'row-1', 9, OWNER)).toBe(2);
    expect(await versions()).toEqual({
      a1: 9,
      a2: 9,
      'other-owner': 1,
      'other-row': 1,
    });
  });

  it('skips a write deleted while the owner is being confirmed', async () => {
    const db = await put(queued('gone', 'row-1'), queued('kept', 'row-1'));

    const updated = await store.updateMutationServerVersions(tableName, 'row-1', 9, OWNER, () =>
      db.delete(REPLICATION_STORES.PENDING_MUTATIONS, 'gone')
    );

    expect(updated).toBe(1);
    expect(await versions()).toEqual({ kept: 9 });
  });

  it('drains 500 distinct versioned rows without reading the whole queue each time', async () => {
    const count = 500;
    const db = await put(...Array.from({ length: count }, (_, i) => queued(`m${i}`, `row-${i}`)));
    // idb's getAll / getAllFromIndex end up in these two; count what each hands back.
    let wholeStoreRecords = 0;
    let indexRecords = 0;
    const storeGetAll = IDBObjectStore.prototype.getAll;
    const indexGetAll = IDBIndex.prototype.getAll;
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      const request = storeGetAll.apply(this, args);
      request.addEventListener('success', () => {
        wholeStoreRecords += (request.result as unknown[]).length;
      });
      return request;
    });
    vi.spyOn(IDBIndex.prototype, 'getAll').mockImplementation(function (this: IDBIndex, ...args) {
      const request = indexGetAll.apply(this, args);
      request.addEventListener('success', () => {
        indexRecords += (request.result as unknown[]).length;
      });
      return request;
    });

    for (let i = 0; i < count; i++) {
      await store.updateMutationServerVersions(tableName, `row-${i}`, 5, OWNER);
      await db.delete(REPLICATION_STORES.PENDING_MUTATIONS, `m${i}`);
    }

    expect(wholeStoreRecords).toBe(0);
    // One candidate per acknowledgement, not 125,250 cumulative records.
    expect(indexRecords).toBeLessThanOrEqual(count);
  });
});
