import type { IDBPDatabase } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import type { Logger } from './dependencies';
import { MutationManager } from './MutationManager';
import { remapDogIdReferences } from './mutation-row-sync';
import { createMutationManagerTestDb } from './test-utils/createMutationManagerTestDb';

const RPC = 'record_waiver_acceptances';
const AUTH_USER_ID = 'desk-secretary';

function createLogger(): Logger {
  return { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
}

/**
 * MYK9-3109. An offline desk queues one paper-waiver write per waiver, and the entry depends on
 * them. A waiver the show dropped meanwhile is refused at once (22023), the entry is held, and
 * discarding the refused waiver sends the entry.
 */
describe('MutationManager: an entry waits for its queued paper waiver (MYK9-3109)', () => {
  let db: IDBPDatabase;
  let manager: MutationManager;
  const sent: string[] = [];

  beforeEach(async () => {
    sent.length = 0;
    db = await createMutationManagerTestDb(`paper-waiver-${crypto.randomUUID()}`, {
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
    const supabase = {
      rpc: vi.fn((name: string) => {
        sent.push(name);
        return Promise.resolve({
          data: null,
          error: {
            code: '22023',
            message: 'This show does not ask for that waiver.',
            hint: 'waiver_not_required',
          },
          status: 400,
        });
      }),
      from: vi.fn((table: string) => ({
        insert: () => ({
          select: () => {
            sent.push(table);
            return Promise.resolve({ data: [{ id: 'entry-1' }], error: null, status: 201 });
          },
        }),
      })),
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: AUTH_USER_ID } } },
          error: null,
        }),
      },
    };
    manager = new MutationManager(supabase as never, {
      logger: createLogger(),
      getCurrentUserId: async () => AUTH_USER_ID,
      getCurrentUploadContext: async () => ({
        authUserId: AUTH_USER_ID,
        supabaseClient: supabase as never,
      }),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('follows a dog added offline to the id the server already holds for it', () => {
    const remapped = remapDogIdReferences({ p_dog_ids: ['local', 'other'] }, 'local', 'server');
    expect(remapped).toEqual({ data: { p_dog_ids: ['server', 'other'] }, changed: true });
  });

  it('holds the entry behind a refused waiver and sends it once the waiver is discarded', async () => {
    const args = { p_method: 'paper', p_waiver_version_ids: ['v-1'] };
    const waiverId = await manager.queueMutation(
      'waiver_acceptances',
      'INSERT',
      'acceptance-1',
      args,
      undefined,
      undefined,
      { name: RPC },
      false
    );
    await manager.queueMutation(
      'entries',
      'INSERT',
      'entry-1',
      { id: 'entry-1' },
      [waiverId],
      undefined,
      undefined,
      false
    );

    await manager.uploadPendingMutations();

    expect(sent).toEqual([RPC]);
    const failed = await manager.getFailedMutations();
    expect(failed.map(m => m.id)).toEqual([waiverId]);
    expect(failed[0]?.error).toContain('does not ask for that waiver');
    expect(await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).toHaveLength(1);

    // No manual upload: Discard itself must send what was waiting.
    await manager.discardFailedMutation(waiverId);

    await vi.waitFor(async () => {
      expect(sent).toEqual([RPC, 'entries']);
      expect(await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).toHaveLength(0);
    });
  });
});
