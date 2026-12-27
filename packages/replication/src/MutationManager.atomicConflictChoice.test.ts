import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { _resetConflictSurfacingForTests, configureConflictSurfacing } from './conflictConfig';
import { promptTokenOf } from './core/commitConflictChoice';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import { ReplicatedTable } from './core/ReplicatedTable';
import type { Logger } from './dependencies';
import { MutationManager } from './MutationManager';
import { readQueuedWithRow } from './readQueuedWithRow';
import { reconcileDirtyRemoteRow } from './reconcileDirtyRemoteRow';
import type {
  PendingMutation,
  ReplicatedRow,
  ReplicationConflictResolution,
  ReplicationConflictSnapshot,
  SyncResult,
} from './types';

/**
 * MYK9-2357: a conflict choice is one IndexedDB transaction. A ringside edit or a replacement
 * conflict that lands while the person is choosing is never overwritten, and a refused choice
 * leaves the queue exactly as it was. The races run across the real transaction boundary: the
 * edit lands while the choice waits on the queue owner, the last thing it awaits before its
 * transaction opens.
 */
interface ClassRow {
  id: string;
  classStatus: string;
}

const USER = 'judge-session';
const CLASS_RPC = 'ringside_update_class';

class ClassesTable extends ReplicatedTable<ClassRow> {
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

describe('a conflict choice is atomic (MYK9-2357)', () => {
  let manager: MutationManager;
  let table: ClassesTable;
  const dispatched: ReplicationConflictSnapshot[] = [];

  const deviceRow = async () => (await table.getReplicatedRow('c1')) as ReplicatedRow<ClassRow>;
  const queued = async () => {
    const db = await databaseManager.getDatabase('test');
    return ((await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[])
      .filter(m => m.tableName === table.getTableName())
      .sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0));
  };
  const prompt = async () => {
    const [current] = await table.getConflictedRows();
    return current!;
  };
  /** Run `landing` while the choice waits on the queue owner, just before its transaction. */
  const whileChoosing = (landing: () => Promise<unknown>) => {
    const resolveOwner = manager.resolveLocalQueueOwner.bind(manager);
    vi.spyOn(manager, 'resolveLocalQueueOwner').mockImplementationOnce(async () => {
      await landing();
      return resolveOwner();
    });
  };

  beforeEach(async () => {
    dispatched.length = 0;
    await databaseManager.reset();
    const db = await databaseManager.getDatabase('test');
    await db.clear(REPLICATION_STORES.PENDING_MUTATIONS);
    configureConflictSurfacing(true);
    vi.stubGlobal('window', {
      dispatchEvent: (event: CustomEvent<ReplicationConflictSnapshot>) => {
        if (event.type === 'replication:conflict') dispatched.push(event.detail);
        return true;
      },
    });
    vi.stubGlobal('navigator', { onLine: false });

    const logger: Logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    manager = new MutationManager({ rpc: vi.fn() } as unknown as SupabaseClient, {
      logger,
      getCurrentUserId: async () => USER,
      getCachedUserId: () => USER,
      getCurrentUploadContext: async () => null,
    });
    table = new ClassesTable(`classes_${crypto.randomUUID()}`);
    table.setMutationManager(manager);

    // The judge started the class offline; the server meanwhile has it cancelled (version 5).
    await table.set('c1', { id: 'c1', classStatus: 'upcoming' }, false, undefined, 4);
    await table.setStatus('c1', 'in_progress');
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
  });

  afterEach(async () => {
    manager.destroy();
    _resetConflictSurfacingForTests();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await databaseManager.reset();
  });

  it.each<ReplicationConflictResolution>(['keep-local', 'take-remote'])(
    '%s: an edit saved while choosing is kept, and the choice is refused with the queue untouched',
    async choice => {
      const shown = promptTokenOf(await prompt());
      whileChoosing(() => table.setStatus('c1', 'completed'));

      const resolved = await table.resolveReplicationConflict('c1', choice, { expected: shown });

      expect(resolved).toBe(false);
      const row = await deviceRow();
      expect(row.data.classStatus).toBe('completed');
      expect(row.syncStatus).toBe('conflict');
      const writes = await queued();
      expect(writes.map(m => m.rpc?.fields?.status)).toEqual(['in_progress', 'completed']);
      expect(writes.every(m => m.serverVersion === 4)).toBe(true);
    }
  );

  it.each<ReplicationConflictResolution>(['keep-local', 'take-remote'])(
    '%s: a replacement conflict with the same row version refuses the old prompt',
    async choice => {
      const before = await queued();
      const shown = await prompt();
      whileChoosing(() =>
        table.markConflict(
          'c1',
          {
            ...shown,
            remoteData: { id: 'c1', classStatus: 'closed' },
            remoteServerVersion: 6,
            detectedAt: shown.detectedAt + 1,
          },
          6
        )
      );

      const resolved = await table.resolveReplicationConflict('c1', choice, {
        expected: promptTokenOf(shown),
      });

      expect(resolved).toBe(false);
      expect(await queued()).toEqual(before);
      const current = await prompt();
      expect(current.remoteServerVersion).toBe(6);
      expect(current.localVersion).toBe(shown.localVersion);
    }
  );

  it.each<ReplicationConflictResolution>(['keep-local', 'take-remote'])(
    '%s: a download of the same server copy while choosing does not refuse the choice (MYK9-3629)',
    async choice => {
      const shown = promptTokenOf(await prompt());
      vi.spyOn(Date, 'now').mockReturnValue(shown.detectedAt + 1000);
      whileChoosing(async () =>
        reconcileDirtyRemoteRow(
          table,
          {},
          {
            id: 'c1',
            existing: (await deviceRow()) as ReplicatedRow<ClassRow> & { baseData: ClassRow },
            remoteLocal: { id: 'c1', classStatus: 'cancelled' },
            remoteServerVersion: 5,
          }
        )
      );

      expect(await table.resolveReplicationConflict('c1', choice, { expected: shown })).toBe(true);
    }
  );

  it.each<ReplicationConflictResolution>(['keep-local', 'take-remote'])(
    '%s: the prompt raised by an edit survives the next download of the same server copy (MYK9-3629)',
    async choice => {
      await table.setStatus('c1', 'completed');
      const shown = promptTokenOf(await prompt());
      vi.spyOn(Date, 'now').mockReturnValue(shown.detectedAt + 1000);
      await reconcileDirtyRemoteRow(
        table,
        {},
        {
          id: 'c1',
          existing: (await deviceRow()) as ReplicatedRow<ClassRow> & { baseData: ClassRow },
          remoteLocal: { id: 'c1', classStatus: 'cancelled' },
          remoteServerVersion: 5,
        }
      );

      expect(await table.resolveReplicationConflict('c1', choice, { expected: shown })).toBe(true);
    }
  );

  it('an edit to a row in conflict raises the prompt again with the edit, and that prompt is answerable', async () => {
    dispatched.length = 0;
    await table.setStatus('c1', 'completed');

    const current = await prompt();
    expect(current.localData).toMatchObject({ classStatus: 'completed' });
    expect(current.localVersion).toBe((await deviceRow()).version);
    expect(dispatched).toEqual([current]);

    expect(
      await table.resolveReplicationConflict('c1', 'keep-local', {
        expected: promptTokenOf(current),
      })
    ).toBe(true);
    const row = await deviceRow();
    expect(row.data.classStatus).toBe('completed');
    expect(row.syncStatus).toBe('pending');
    expect((await queued()).map(m => m.serverVersion)).toEqual([5, 5]);
  });

  it('keep-local commits the row and the queue together, and a later edit builds on it', async () => {
    const shown = promptTokenOf(await prompt());
    expect(await table.resolveReplicationConflict('c1', 'keep-local', { expected: shown })).toBe(
      true
    );
    const kept = await deviceRow();
    expect(kept.syncStatus).toBe('pending');
    expect(kept.serverVersion).toBe(5);
    expect((await queued()).map(m => m.serverVersion)).toEqual([5]);

    await table.setStatus('c1', 'completed');
    expect((await deviceRow()).syncStatus).toBe('pending');
    expect((await queued()).map(m => [m.rpc?.fields?.status, m.serverVersion])).toEqual([
      ['in_progress', 5],
      ['completed', 5],
    ]);
  });

  it('take-remote deletes the queued write and shows the server copy in one step', async () => {
    const shown = promptTokenOf(await prompt());
    expect(await table.resolveReplicationConflict('c1', 'take-remote', { expected: shown })).toBe(
      true
    );
    expect(await queued()).toEqual([]);
    const row = await deviceRow();
    expect(row.data.classStatus).toBe('cancelled');
    expect(row.syncStatus).toBe('synced');
  });

  it('a second answer to the same prompt is refused', async () => {
    const shown = promptTokenOf(await prompt());
    expect(await table.resolveReplicationConflict('c1', 'keep-local', { expected: shown })).toBe(
      true
    );
    const after = await queued();

    expect(await table.resolveReplicationConflict('c1', 'take-remote', { expected: shown })).toBe(
      false
    );
    expect(await queued()).toEqual(after);
  });

  it('the uploader reads a queued write and its row from one snapshot', async () => {
    const db = await databaseManager.getDatabase('test');
    const [write] = await queued();
    const row = await deviceRow();

    const read = readQueuedWithRow(db, write!.id);
    // A choice's write (delete the queued write, release the row) is issued right behind the
    // read. Read in two transactions, the row read would land after it: a deleted write next to
    // a released row, which the uploader would send.
    const choice = db.transaction(
      [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.REPLICATED_TABLES],
      'readwrite'
    );
    void choice.objectStore(REPLICATION_STORES.PENDING_MUTATIONS).delete(write!.id);
    void choice
      .objectStore(REPLICATION_STORES.REPLICATED_TABLES)
      .put({ ...row, syncStatus: 'synced', isDirty: false, conflict: undefined });

    const seen = await read;
    await choice.done;
    expect(seen.mutation?.id).toBe(write!.id);
    expect(seen.row?.syncStatus).toBe('conflict');
    expect(await queued()).toEqual([]);
  });
});
