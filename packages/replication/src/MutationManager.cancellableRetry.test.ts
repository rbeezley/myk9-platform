import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IDBPDatabase } from 'idb';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MutationManager, type MutationManagerOptions } from './MutationManager';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import { createMutationManagerTestDb } from './test-utils/createMutationManagerTestDb';
import type { PendingMutation } from './types';

/**
 * MYK9-2609: on a hotspot with no uplink, Try again waits on a sign-in refresh the app cannot
 * stop. Cancelling it must stop the write that would follow, even when the lookup answers late,
 * and Discard must not wait on that lookup at all.
 */
const TEST_DB_NAME = 'test-mutation-manager-cancellable-retry-db';

function failed(id: string): PendingMutation {
  return {
    id,
    tableName: 'entries',
    operation: 'UPDATE',
    rowId: id,
    data: { id },
    timestamp: 1,
    retries: 3,
    status: 'failed',
    failedAt: 1,
    authUserId: 'user-a',
  } as PendingMutation;
}

/** A sign-in lookup the test answers by hand, like a refresh that comes back late. */
function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('MutationManager cancellable Try again and local Discard (MYK9-2609)', () => {
  let db: IDBPDatabase;
  let manager: MutationManager;
  let currentUserId: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
  let cachedUserId: ReturnType<typeof vi.fn<() => string | null>>;

  beforeEach(async () => {
    db = await createMutationManagerTestDb(TEST_DB_NAME);
    await db.clear(REPLICATION_STORES.PENDING_MUTATIONS);
    await db.clear(REPLICATION_STORES.FAILED_MUTATIONS);
    vi.spyOn(databaseManager, 'getDatabase').mockResolvedValue(db);
    // A hotspot with no uplink: the browser still says it is online.
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: true },
    });
    currentUserId = vi.fn(async () => 'user-a');
    cachedUserId = vi.fn(() => 'user-a');
    manager = new MutationManager(
      { from: vi.fn(), rpc: vi.fn() } as unknown as SupabaseClient,
      {
        getCurrentUserId: currentUserId,
        getCachedUserId: cachedUserId,
      } as MutationManagerOptions
    );
    vi.spyOn(
      manager as unknown as { scheduleUpload: () => void },
      'scheduleUpload'
    ).mockImplementation(() => undefined);
  });

  afterEach(() => {
    manager.destroy();
    db.close();
    vi.restoreAllMocks();
  });

  it('a retry cancelled while the sign-in lookup is pending never requeues, even when the lookup answers later', async () => {
    await db.put(REPLICATION_STORES.FAILED_MUTATIONS, failed('m1'));
    const lookup = deferred();
    currentUserId.mockReturnValueOnce(lookup.promise);
    const controller = new AbortController();

    const retry = manager.retryFailedMutation('m1', controller.signal);
    controller.abort();
    await expect(retry).rejects.toBeDefined();

    lookup.resolve('user-a');
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(await db.get(REPLICATION_STORES.FAILED_MUTATIONS, 'm1')).toBeDefined();
    expect(await db.get(REPLICATION_STORES.PENDING_MUTATIONS, 'm1')).toBeUndefined();
  });

  it('a retry cancelled during the second sign-in check never requeues', async () => {
    await db.put(REPLICATION_STORES.FAILED_MUTATIONS, failed('m1'));
    const second = deferred();
    currentUserId.mockResolvedValueOnce('user-a').mockReturnValueOnce(second.promise);
    const controller = new AbortController();

    const retry = manager.retryFailedMutation('m1', controller.signal);
    await vi.waitFor(() => expect(currentUserId).toHaveBeenCalledTimes(2));
    controller.abort();
    second.resolve('user-a');
    await expect(retry).rejects.toBeDefined();

    expect(await db.get(REPLICATION_STORES.FAILED_MUTATIONS, 'm1')).toBeDefined();
    expect(await db.get(REPLICATION_STORES.PENDING_MUTATIONS, 'm1')).toBeUndefined();
  });

  it('a retry cancelled while the database is still opening stops at once and never requeues', async () => {
    await db.put(REPLICATION_STORES.FAILED_MUTATIONS, failed('m1'));
    let openDb!: (value: IDBPDatabase) => void;
    vi.mocked(databaseManager.getDatabase).mockReturnValueOnce(
      new Promise<IDBPDatabase>(resolve => {
        openDb = resolve;
      })
    );
    const controller = new AbortController();

    const retry = manager.retryFailedMutation('m1', controller.signal);
    await vi.waitFor(() => expect(databaseManager.getDatabase).toHaveBeenCalled());
    controller.abort();
    await expect(retry).rejects.toBeDefined();

    openDb(db);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(await db.get(REPLICATION_STORES.FAILED_MUTATIONS, 'm1')).toBeDefined();
    expect(await db.get(REPLICATION_STORES.PENDING_MUTATIONS, 'm1')).toBeUndefined();
  });

  it('a retry that is not cancelled still requeues', async () => {
    await db.put(REPLICATION_STORES.FAILED_MUTATIONS, failed('m1'));

    await manager.retryFailedMutation('m1', new AbortController().signal);

    expect(await db.get(REPLICATION_STORES.FAILED_MUTATIONS, 'm1')).toBeUndefined();
    expect(await db.get(REPLICATION_STORES.PENDING_MUTATIONS, 'm1')).toMatchObject({
      status: 'pending',
    });
  });

  it('Discard uses the saved owner and does not wait on a stalled sign-in lookup', async () => {
    await db.put(REPLICATION_STORES.FAILED_MUTATIONS, failed('m1'));
    currentUserId.mockImplementation(() => new Promise<string>(() => undefined));

    await expect(manager.discardFailedMutation('m1')).resolves.toBe('discarded');

    expect(currentUserId).not.toHaveBeenCalled();
    expect(await db.get(REPLICATION_STORES.FAILED_MUTATIONS, 'm1')).toBeUndefined();
  });

  it('Discard says the write is queued when a Try again already requeued it', async () => {
    await db.put(REPLICATION_STORES.FAILED_MUTATIONS, failed('m1'));
    await manager.retryFailedMutation('m1');

    await expect(manager.discardFailedMutation('m1')).resolves.toBe('queued');

    expect(await db.get(REPLICATION_STORES.PENDING_MUTATIONS, 'm1')).toBeDefined();
  });

  it('Discard cleans up after the record it deleted, even one that failed again during the owner check', async () => {
    const afterDiscard = vi.spyOn(manager.discardReverters, 'afterDiscard');
    cachedUserId
      .mockImplementationOnce(() => 'user-a')
      .mockImplementationOnce(() => {
        // The write fails again (lands in the failed store) while the owner check runs.
        void db.put(REPLICATION_STORES.FAILED_MUTATIONS, failed('m1'));
        return 'user-a';
      });

    await expect(manager.discardFailedMutation('m1')).resolves.toBe('discarded');

    expect(await db.get(REPLICATION_STORES.FAILED_MUTATIONS, 'm1')).toBeUndefined();
    expect(afterDiscard).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: 'm1' }),
      expect.any(Boolean)
    );
  });

  it('Discard says gone when the write is neither failed nor queued', async () => {
    await expect(manager.discardFailedMutation('nothing')).resolves.toBe('gone');
  });

  it('Discard is still refused when a different account is saved mid-operation', async () => {
    await db.put(REPLICATION_STORES.FAILED_MUTATIONS, failed('m1'));
    cachedUserId.mockReturnValueOnce('user-a').mockReturnValueOnce('user-b');

    await expect(manager.discardFailedMutation('m1')).rejects.toThrow(/user changed/i);

    expect(await db.get(REPLICATION_STORES.FAILED_MUTATIONS, 'm1')).toBeDefined();
  });
});
