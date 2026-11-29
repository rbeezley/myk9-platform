import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { _resetConflictSurfacingForTests, configureConflictSurfacing } from './conflictConfig';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import { ReplicatedTable } from './core/ReplicatedTable';
import type { Logger } from './dependencies';
import { MutationManager } from './MutationManager';
import { reconcileDirtyRemoteRow } from './reconcileDirtyRemoteRow';
import type { PendingMutation, ReplicatedRow, SyncResult } from './types';

/**
 * MYK9-2337: the same collision, answered OFFLINE past JWT expiry. The live session lookup
 * throws; the persisted account still names the queue owner. Both choices must resolve, and a
 * failed reconcile must leave the conflict snapshot in IndexedDB so the person can choose again.
 */
interface ClassRow {
  id: string;
  classStatus: string;
}

const USER = 'judge-passcode-session';
const CLASS_RPC = 'ringside_update_class';

class ClassesTable extends ReplicatedTable<ClassRow> {
  // As ReplicatedClassesTable: Discard of a refused write puts the row back to the server's copy.
  protected override readonly revertsOnDiscard = true;
  async sync(): Promise<SyncResult> {
    return {
      tableName: this.getTableName(),
      success: true,
      operation: 'incremental-sync',
      rowsAffected: 0,
      duration: 0,
    };
  }
  protected resolveConflict(_local: ClassRow, remote: ClassRow): ClassRow {
    return remote;
  }
  /** The ringside status write: an RPC delta, like ReplicatedClassesTable.updateClass. */
  async setStatus(id: string, classStatus: string): Promise<void> {
    await this.writeAndQueue(
      id,
      { id, classStatus },
      {
        operation: 'UPDATE',
        payload: { status: classStatus },
        rpc: { name: CLASS_RPC, idParam: 'p_class_id', fields: { status: classStatus } },
      }
    );
  }
}

interface ServerClass {
  status: string;
  version: number;
}

/** ringside_update_class's OCC: a stale p_expected_version raises 40001 with the version in DETAIL. */
function makeServer(row: ServerClass) {
  const state = { refuse: null as null | { code: string; message: string } };
  const rpc = vi.fn(async (_name: string, args: Record<string, unknown>) => {
    if (state.refuse) return { data: null, error: state.refuse, status: 403 };
    if (args.p_expected_version !== null && args.p_expected_version !== row.version) {
      return {
        data: null,
        error: { code: '40001', message: 'Version conflict', details: String(row.version) },
        status: 409,
      };
    }
    row.status = (args.p_fields as { status: string }).status;
    row.version += 1;
    return { data: row.version, error: null, status: 200 };
  });
  return { supabase: { rpc } as unknown as SupabaseClient, rpc, state };
}

describe('conflict choices offline past session expiry (MYK9-2337)', () => {
  let manager: MutationManager;
  let table: ClassesTable;
  let expired = false;
  let rpc: ReturnType<typeof makeServer>['rpc'];

  const deviceRow = async () => (await table.getReplicatedRow('c1')) as ReplicatedRow<ClassRow>;
  const queued = async () => {
    const db = await databaseManager.getDatabase('test');
    return ((await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[]).filter(
      m => m.tableName === table.getTableName()
    );
  };

  beforeEach(async () => {
    expired = false;
    await databaseManager.reset();
    const db = await databaseManager.getDatabase('test');
    await db.clear(REPLICATION_STORES.PENDING_MUTATIONS);
    await db.clear(REPLICATION_STORES.FAILED_MUTATIONS);
    configureConflictSurfacing(true);
    Object.defineProperty(globalThis, 'localStorage', {
      value: { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() },
      configurable: true,
    });
    vi.stubGlobal('window', { dispatchEvent: () => true });

    const server = { status: 'upcoming', version: 4 };
    const fake = makeServer(server);
    const logger: Logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    manager = new MutationManager(fake.supabase, {
      logger,
      retryBackoffBase: 60_000,
      getCurrentUserId: async () => {
        if (expired) throw new Error('AuthRetryableFetchError');
        return USER;
      },
      getCachedUserId: () => USER,
      getCurrentUploadContext: async () => ({ authUserId: USER, supabaseClient: fake.supabase }),
    });
    table = new ClassesTable(`classes_${crypto.randomUUID()}`);
    table.setMutationManager(manager);

    await table.set('c1', { id: 'c1', classStatus: 'upcoming' }, false, undefined, 4);
    await table.setStatus('c1', 'in_progress');
    server.status = 'cancelled';
    server.version = 5;
    await manager.uploadPendingMutations();
    const existing = (await deviceRow()) as ReplicatedRow<ClassRow> & { baseData: ClassRow };
    const outcome = await reconcileDirtyRemoteRow(
      table,
      {},
      {
        id: 'c1',
        existing,
        remoteLocal: { id: 'c1', classStatus: 'cancelled' },
        remoteServerVersion: 5,
      }
    );
    expect(outcome.conflict).toBe(true);
    rpc = fake.rpc;
    rpc.mockClear();

    // The phone is now offline and the session token has expired.
    expired = true;
    vi.stubGlobal('navigator', { onLine: false });
  });

  afterEach(async () => {
    manager.destroy();
    _resetConflictSurfacingForTests();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await databaseManager.reset();
  });

  it('Keep my change: clears the conflict and moves the queued write to the server version', async () => {
    expect(await table.resolveReplicationConflict('c1', 'keep-local')).toBe(true);

    const row = await deviceRow();
    expect(row.syncStatus).toBe('pending');
    expect(row.conflict).toBeUndefined();
    const [write] = await queued();
    expect(write?.serverVersion).toBe(5);
    // Sending stays gated on a live session: offline it only clears the retry wait.
    expect(await manager.sendRowNow(table.getTableName(), 'c1')).toEqual([]);
  });

  it('Keep the other change: discards the queued write and shows the server copy, in one write', async () => {
    expect(await table.resolveReplicationConflict('c1', 'take-remote')).toBe(true);

    expect(await queued()).toEqual([]);
    const row = await deviceRow();
    expect(row.data.classStatus).toBe('cancelled');
    expect(row.syncStatus).not.toBe('conflict');
  });

  /** Runs `interfere` after the choice read the row and before its write (MYK9-2357). */
  const interfereBeforeCommit = (interfere: () => Promise<unknown>) => {
    const commit = manager.commitConflictResolution.bind(manager);
    vi.spyOn(manager, 'commitConflictResolution').mockImplementationOnce(
      async (...args: Parameters<typeof commit>) => {
        await interfere();
        return commit(...args);
      }
    );
  };
  const replaceConflict = async () => {
    const first = (await deviceRow()).conflict!;
    await table.markConflict(
      'c1',
      { ...first, detectedAt: first.detectedAt + 1, remoteServerVersion: 6 },
      6
    );
  };

  it('Keep my change is refused, leaving the conflict and the queue, when an edit lands first (MYK9-2357)', async () => {
    const before = await queued();
    // The judge saves another edit to the same entry while the choice is being resolved.
    interfereBeforeCommit(() => table.setStatus('c1', 'completed'));

    expect(await table.resolveReplicationConflict('c1', 'keep-local')).toBe(false);

    const row = await deviceRow();
    expect(row.data.classStatus).toBe('completed');
    expect(row.conflict).toBeDefined();
    // The queued writes were not rebased onto the server version.
    expect(await queued()).toEqual(expect.arrayContaining(before));
    expect(before[0]?.serverVersion).not.toBe(5);
  });

  it('Keep my change leaves the queued write alone when a replacement conflict lands first (MYK9-2357)', async () => {
    const before = await queued();
    interfereBeforeCommit(replaceConflict);

    expect(await table.resolveReplicationConflict('c1', 'keep-local')).toBe(false);

    expect(await queued()).toEqual(before);
    expect((await deviceRow()).conflict?.remoteServerVersion).toBe(6);
  });

  it('Keep the other change leaves the queued write when a replacement conflict lands first (MYK9-2357)', async () => {
    const before = await queued();
    interfereBeforeCommit(replaceConflict);

    expect(await table.resolveReplicationConflict('c1', 'take-remote')).toBe(false);

    // Nothing was discarded, so Keep my change still has a write to send.
    expect(await queued()).toEqual(before);
    expect((await deviceRow()).syncStatus).toBe('conflict');
  });

  it('a prompt is refused when a local edit moved the row version while it was open (MYK9-2357)', async () => {
    const shown = (await deviceRow()).conflict!;
    await table.setStatus('c1', 'completed');
    const before = await queued();
    expect(before).toHaveLength(2);

    expect(await table.resolveReplicationConflict('c1', 'take-remote', { expected: shown })).toBe(
      false
    );
    expect(await table.resolveReplicationConflict('c1', 'keep-local', { expected: shown })).toBe(
      false
    );
    expect(await queued()).toEqual(before);
    // Nothing rebuilds the prompt: the row still holds the conflict as detected, and the next
    // sync's own detection raises a fresh one.
    expect((await table.getConflictedRows())[0]).toEqual(shown);
    expect((await deviceRow()).syncStatus).toBe('conflict');
  });

  it('a claim for another row version is refused by clearConflict', async () => {
    const claim = { version: (await deviceRow()).version, conflictId: 'x' };
    expect(await table.clearConflict('c1', 5, { claim })).toBe(false);
    expect((await deviceRow()).syncStatus).toBe('conflict');
  });

  it('a replacement snapshot with the same row version is a different conflict (MYK9-2357)', async () => {
    const first = (await deviceRow()).conflict!;
    await replaceConflict();
    expect((await deviceRow()).version).toBe(first.localVersion);

    // The prompt built from the first snapshot is stale: refused, nothing released.
    expect(await table.resolveReplicationConflict('c1', 'keep-local', { expected: first })).toBe(
      false
    );
    expect(await table.resolveReplicationConflict('c1', 'take-remote', { expected: first })).toBe(
      false
    );
    expect((await deviceRow()).syncStatus).toBe('conflict');
    expect(await queued()).toHaveLength(1);

    // The prompt for the replacement still works.
    const [replacement] = await table.getConflictedRows();
    expect(
      await table.resolveReplicationConflict('c1', 'take-remote', { expected: replacement })
    ).toBe(true);
  });

  describe('a failed write offline past expiry (MYK9-2359)', () => {
    let failedId: string;

    beforeEach(async () => {
      const db = await databaseManager.getDatabase('test');
      const [write] = await queued();
      failedId = write!.id;
      await db.delete(REPLICATION_STORES.PENDING_MUTATIONS, failedId);
      await db.put(REPLICATION_STORES.FAILED_MUTATIONS, { ...write!, status: 'failed' });
    });

    const failedCount = async () => (await manager.getFailedMutations()).length;

    it('Discard removes the failed write through the queue-owner guard', async () => {
      await manager.discardFailedMutation(failedId);
      expect(await failedCount()).toBe(0);
    });

    it('Try again does not requeue a failed write that Discard removed while it waited on sign-in (MYK9-2359)', async () => {
      expired = false;
      vi.stubGlobal('navigator', { onLine: true });
      // The sign-in check runs between Try again's read and its write; Discard lands there.
      const requireSame = manager['requireSameCurrentUserId'].bind(manager);
      vi.spyOn(
        manager as unknown as { requireSameCurrentUserId: typeof requireSame },
        'requireSameCurrentUserId'
      ).mockImplementationOnce(async (...args: Parameters<typeof requireSame>) => {
        await manager.discardFailedMutation(failedId);
        return requireSame(...args);
      });

      await manager.retryFailedMutation(failedId);

      expect(await failedCount()).toBe(0);
      expect(await queued()).toEqual([]);
    });

    it('Try again needs a live session and leaves the failed write in place', async () => {
      await expect(manager.retryFailedMutation(failedId)).rejects.toThrow();
      expect(await failedCount()).toBe(1);
      expect(await queued()).toEqual([]);
    });
  });

  it('queue reads answer offline from the persisted account', async () => {
    expect(await manager.getPendingMutationsForRow(table.getTableName(), 'c1')).toHaveLength(1);
    expect(await manager.getFailedMutations()).toEqual([]);
  });

  it('a failed write leaves the conflict snapshot and the queued write untouched', async () => {
    const before = (await queued())[0];
    vi.spyOn(manager, 'commitConflictResolution').mockRejectedValueOnce(
      new Error('queue unavailable')
    );

    await expect(table.resolveReplicationConflict('c1', 'keep-local')).rejects.toThrow(
      'queue unavailable'
    );

    const row = await deviceRow();
    expect(row.syncStatus).toBe('conflict');
    expect(row.conflict).toBeDefined();
    expect((await queued())[0]).toEqual(before);

    // The person can choose again, and it now succeeds.
    expect(await table.resolveReplicationConflict('c1', 'keep-local')).toBe(true);
    expect((await deviceRow()).conflict).toBeUndefined();
  });

  describe('an upload pass overlapping a choice (MYK9-2357)', () => {
    /** Runs the choice once, right before the pass reads the row after reading the queued write. */
    const chooseDuringUpload = async (resolution: 'keep-local' | 'take-remote') => {
      expired = false;
      vi.stubGlobal('navigator', { onLine: true });
      const db = await databaseManager.getDatabase('MutationManager');
      // The earlier refused upload left a retry wait; the pass under test must reach the row read.
      for (const write of await queued()) {
        await db.put(REPLICATION_STORES.PENDING_MUTATIONS, { ...write, nextRetryAt: undefined });
      }
      const realGet = db.get.bind(db);
      let chosen = false;
      vi.spyOn(db, 'get').mockImplementation((async (store: string, key: unknown) => {
        if (store === REPLICATION_STORES.REPLICATED_TABLES && !chosen) {
          chosen = true;
          await table.resolveReplicationConflict('c1', resolution);
        }
        return realGet(store as never, key as never);
      }) as typeof db.get);
      await manager.uploadPendingMutations();
    };

    it('does not send a write the person discarded while the pass was reading', async () => {
      await chooseDuringUpload('take-remote');
      expect(rpc).not.toHaveBeenCalled();
    });

    it('does not send the pre-rebase write when the person kept their change meanwhile', async () => {
      await chooseDuringUpload('keep-local');
      expect(rpc).not.toHaveBeenCalled();
    });
  });
});
