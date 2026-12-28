import type { IDBPDatabase } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import type { Logger } from './dependencies';
import { MutationManager } from './MutationManager';
import { QueueOwnerChangedError } from './mutation-identity';
import { createMutationManagerTestDb } from './test-utils/createMutationManagerTestDb';
import type { PendingMutation } from './types';

const RPC = 'record_enrollment_payment';
const SECRETARY = 'desk-secretary';

function createLogger(): Logger {
  return { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
}

const payment = (rowId = 'pay-1') => ({
  tableName: 'show_payments',
  operation: 'INSERT' as const,
  rowId,
  data: { p_enrollment_id: 'form-1', p_kind: 'payment', p_amount: 25, p_client_payment_id: rowId },
  rpc: { name: RPC },
  showId: 'show-1',
});

/**
 * MYK9-2479: a desk payment is stamped only with the account captured when Save was pressed, read
 * from the saved sign-in under the write lock. It is sent once per server answer, and a refusal
 * stops at once with its code kept.
 */
describe('MutationManager: offline desk payments (MYK9-2479)', () => {
  let db: IDBPDatabase;
  let persisted: string | null;
  let rpcAnswers: Array<{ data: unknown; error: unknown; status: number }>;
  const sent: Array<Record<string, unknown>> = [];
  let getCurrentUserId: Mock<() => Promise<string | null>>;
  const managers: MutationManager[] = [];

  function build() {
    const supabase = {
      rpc: vi.fn((name: string, args: Record<string, unknown>) => {
        sent.push({ name, ...args });
        return Promise.resolve(
          rpcAnswers.shift() ?? { data: { payment_status: 'pending' }, error: null, status: 200 }
        );
      }),
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: SECRETARY } } },
          error: null,
        }),
      },
    };
    const manager = new MutationManager(supabase as never, {
      logger: createLogger(),
      getCurrentUserId,
      getCachedUserId: () => persisted,
      getCurrentUploadContext: async () => ({
        authUserId: SECRETARY,
        supabaseClient: supabase as never,
      }),
    });
    managers.push(manager);
    return manager;
  }

  beforeEach(async () => {
    sent.length = 0;
    persisted = SECRETARY;
    rpcAnswers = [];
    getCurrentUserId = vi.fn(async () => SECRETARY);
    db = await createMutationManagerTestDb(`desk-payment-${crypto.randomUUID()}`, {
      includeSyncMetadata: true,
    });
    vi.spyOn(databaseManager, 'getDatabase').mockResolvedValue(db);
    Object.defineProperty(globalThis, 'localStorage', {
      value: { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: { dispatchEvent: vi.fn() },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  });

  afterEach(() => {
    // MYK9-3664: a failed send leaves a retry timer. Left running, it fires in a later test and
    // sends that test's queue alongside its own manager.
    managers.splice(0).forEach(manager => manager.destroy());
    vi.restoreAllMocks();
  });

  it('stamps the captured account and never asks the live session', async () => {
    const manager = build();
    await manager.queueMutationAsOwner(SECRETARY, payment());

    const [queued] = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[];
    expect(queued).toMatchObject({ authUserId: SECRETARY, rowId: 'pay-1', rpc: { name: RPC } });
    expect(getCurrentUserId).not.toHaveBeenCalled();
  });

  it('writes nothing when another account is now saved on the device', async () => {
    const manager = build();
    persisted = 'second-secretary';

    await expect(manager.queueMutationAsOwner(SECRETARY, payment())).rejects.toBeInstanceOf(
      QueueOwnerChangedError
    );
    expect(await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).toHaveLength(0);
  });

  it('writes nothing when no sign-in is saved, even if a live session answers', async () => {
    const manager = build();
    persisted = null;

    await expect(manager.queueMutationAsOwner(SECRETARY, payment())).rejects.toBeInstanceOf(
      QueueOwnerChangedError
    );
    expect(getCurrentUserId).not.toHaveBeenCalled();
    expect(await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).toHaveLength(0);
  });

  it('sends the same id with the same arguments on a resend after a lost answer', async () => {
    const manager = build();
    rpcAnswers = [{ data: null, error: { message: 'Failed to fetch' }, status: 0 }];
    await manager.queueMutationAsOwner(SECRETARY, payment());

    await manager.uploadPendingMutations();
    const [waiting] = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[];
    await db.put(REPLICATION_STORES.PENDING_MUTATIONS, { ...waiting, nextRetryAt: 0 });
    await manager.uploadPendingMutations();

    expect(sent).toHaveLength(2);
    expect(sent[0]).toEqual(sent[1]);
    expect(sent[1]).toMatchObject({ name: RPC, p_client_payment_id: 'pay-1', p_amount: 25 });
    expect(await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).toHaveLength(0);
  });

  it('stops a 22023 refusal at once and keeps its code', async () => {
    const manager = build();
    rpcAnswers = [
      {
        data: null,
        error: { code: '22023', message: 'This show was deleted.' },
        status: 400,
      },
    ];
    await manager.queueMutationAsOwner(SECRETARY, payment());

    await manager.uploadPendingMutations();

    expect(sent).toHaveLength(1);
    const failed = await manager.getFailedMutations();
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ errorCode: '22023', failureKind: 'permanent' });
  });

  it('holds a payment behind the late entry it depends on, then sends it after (MYK9-2481)', async () => {
    const manager = build();
    const entryWrite = await manager.queueMutation(
      'entries',
      'INSERT',
      'entry-1',
      { p_entry: 'entry-1' },
      undefined,
      undefined,
      { name: 'save_late_entry' },
      false // no auto-upload: this test decides when each pass runs
    );
    await manager.queueMutationAsOwner(SECRETARY, {
      ...payment(),
      data: { p_entry_id: 'entry-1', p_amount: 25, p_client_payment_id: 'pay-1' },
      rpc: { name: 'record_entry_form_payment' },
      dependsOn: [entryWrite],
    });
    const queued = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[];
    expect(queued.find(m => m.rowId === 'pay-1')?.dependsOn).toEqual([entryWrite]);

    // The entry's insert fails (no answer): the payment is not sent.
    rpcAnswers = [{ data: null, error: { message: 'Failed to fetch' }, status: 0 }];
    await manager.uploadPendingMutations();
    expect(sent.map(call => call.name)).toEqual(['save_late_entry']);

    // The entry is saved: the payment follows it, under its own id.
    for (const waiting of (await db.getAll(
      REPLICATION_STORES.PENDING_MUTATIONS
    )) as PendingMutation[]) {
      await db.put(REPLICATION_STORES.PENDING_MUTATIONS, { ...waiting, nextRetryAt: 0 });
    }
    await manager.uploadPendingMutations();
    expect(sent.map(call => call.name)).toEqual([
      'save_late_entry',
      'save_late_entry',
      'record_entry_form_payment',
    ]);
    expect(sent[2]).toMatchObject({ p_entry_id: 'entry-1', p_client_payment_id: 'pay-1' });
    expect(await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).toHaveLength(0);
  });

  it('stops a 22023 refusal of a payment named by its entry at once (MYK9-2481)', async () => {
    const manager = build();
    rpcAnswers = [
      {
        data: null,
        error: { code: '22023', message: 'entry entry-1 has no entry form' },
        status: 400,
      },
    ];
    await manager.queueMutationAsOwner(SECRETARY, {
      ...payment(),
      data: { p_entry_id: 'entry-1', p_amount: 25, p_client_payment_id: 'pay-1' },
      rpc: { name: 'record_entry_form_payment' },
    });

    await manager.uploadPendingMutations();

    expect(sent).toHaveLength(1);
    const failed = await manager.getFailedMutations();
    expect(failed[0]).toMatchObject({ errorCode: '22023', failureKind: 'permanent' });
  });
});
