import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { _resetConflictSurfacingForTests, configureConflictSurfacing } from './conflictConfig';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import { ReplicatedTable } from './core/ReplicatedTable';
import type { Logger } from './dependencies';
import { MutationManager } from './MutationManager';
import { reconcileDirtyRemoteRow } from './reconcileDirtyRemoteRow';
import type { PendingMutation, SyncResult } from './types';

/**
 * MYK9-2357 on the real queue: a judge's save that lands while a conflict choice is being
 * released must keep its queued payload, and the conflict must stay for the person to choose again.
 */
interface DogRow {
  id: string;
  status: string;
}

const USER = 'judge-passcode-session';

class DogsTable extends ReplicatedTable<DogRow> {
  async sync(): Promise<SyncResult> {
    return {
      tableName: this.getTableName(),
      success: true,
      operation: 'incremental-sync',
      rowsAffected: 0,
      duration: 0,
    };
  }
  protected resolveConflict(_local: DogRow, remote: DogRow): DogRow {
    return remote;
  }
  /** Public so a test can watch the table's reads. */
  override async init() {
    return super.init();
  }
  protected override rebuildUpdatePayload(row: DogRow): Record<string, unknown> {
    return { status: row.status };
  }
  async setStatus(id: string, status: string): Promise<void> {
    await this.writeAndQueue(id, { id, status }, { operation: 'UPDATE', payload: { status } });
  }
}

describe('a save landing while a conflict choice is released (MYK9-2357)', () => {
  let manager: MutationManager;
  let table: DogsTable;

  const queued = async () => {
    const db = await databaseManager.getDatabase('test');
    return ((await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[])
      .filter(m => m.tableName === table.getTableName())
      .sort((a, b) => a.timestamp - b.timestamp);
  };

  beforeEach(async () => {
    await databaseManager.reset();
    configureConflictSurfacing(true);
    Object.defineProperty(globalThis, 'localStorage', {
      value: { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() },
      configurable: true,
    });
    vi.stubGlobal('window', { dispatchEvent: () => true });
    const logger: Logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    const supabase = { rpc: vi.fn() } as unknown as SupabaseClient;
    manager = new MutationManager(supabase, {
      logger,
      getCurrentUserId: async () => USER,
      getCurrentUploadContext: async () => ({ authUserId: USER, supabaseClient: supabase }),
    });
    table = new DogsTable(`dogs_${crypto.randomUUID()}`);
    table.setMutationManager(manager);

    await table.set('d1', { id: 'd1', status: 'ready' }, false, undefined, 4);
    await table.setStatus('d1', 'checked-in');
    const row = (await table.getReplicatedRow('d1'))!;
    await table.markConflict('d1', {
      tableName: table.getTableName(),
      rowId: 'd1',
      fields: ['status'],
      localData: { id: 'd1', status: 'checked-in' },
      remoteData: { id: 'd1', status: 'absent' },
      baseData: { id: 'd1', status: 'ready' },
      baseVersion: row.baseVersion ?? 0,
      localVersion: row.version,
      remoteServerVersion: 5,
      detectedAt: 1,
    });
  });

  afterEach(async () => {
    manager.destroy();
    _resetConflictSurfacingForTests();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await databaseManager.reset();
  });

  /** Runs `save` once, right after clearConflict's first read of the row. */
  function saveAfterFirstRead(save: () => Promise<void>) {
    const realInit = table.init.bind(table);
    const realClear = table.clearConflict.bind(table);
    let armed = false;
    let fired = false;
    vi.spyOn(table, 'clearConflict').mockImplementation(async (...args) => {
      armed = true;
      return realClear(...args);
    });
    vi.spyOn(table, 'init').mockImplementation(async () => {
      const db = await realInit();
      return new Proxy(db, {
        get(target, prop) {
          if (prop !== 'get') {
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' ? value.bind(target) : value;
          }
          return async (...args: Parameters<typeof target.get>) => {
            const found = await target.get(...args);
            if (armed && !fired && args[0] === REPLICATION_STORES.REPLICATED_TABLES) {
              fired = true;
              await save();
            }
            return found;
          };
        },
      });
    });
  }

  it('keeps the newer queued payload and leaves the conflict to choose again', async () => {
    saveAfterFirstRead(() => table.setStatus('d1', 'absent-newer'));

    await expect(table.resolveReplicationConflict('d1', 'keep-local')).rejects.toMatchObject({
      name: 'ConflictChangedError',
    });

    const mutations = await queued();
    expect(mutations.at(-1)?.data).toMatchObject({ status: 'absent-newer' });
    const after = await table.getReplicatedRow('d1');
    expect(after?.syncStatus).toBe('conflict');
    expect(after?.data).toMatchObject({ status: 'absent-newer' });
  });

  it('a save landing after the check and before the rewrite is never rewritten', async () => {
    const realReconcile = manager.reconcilePendingMutationsForRow.bind(manager);
    vi.spyOn(manager, 'reconcilePendingMutationsForRow').mockImplementation(async (...args) => {
      await table.setStatus('d1', 'absent-newer');
      return realReconcile(...args);
    });

    await expect(table.resolveReplicationConflict('d1', 'keep-local')).rejects.toMatchObject({
      name: 'ConflictChangedError',
    });

    expect((await queued()).at(-1)?.data).toMatchObject({ status: 'absent-newer' });
    expect((await table.getReplicatedRow('d1'))?.syncStatus).toBe('conflict');
  });

  it('Keep the other change: a save after the token read keeps its queued write', async () => {
    const token = (await table.getConflictToken('d1'))!;
    await table.setStatus('d1', 'newer-save');

    await manager.discardPendingMutationsForRow(table.getTableName(), 'd1', {
      throughRowRevision: token.version,
    });
    await expect(
      table.resolveReplicationConflict('d1', 'take-remote', { expected: token })
    ).rejects.toMatchObject({ name: 'ConflictChangedError' });

    const mutations = await queued();
    expect(mutations).toHaveLength(1);
    expect(mutations[0]?.data).toMatchObject({ status: 'newer-save' });
    expect((await table.getReplicatedRow('d1'))?.syncStatus).toBe('conflict');
  });

  it('announces a replacement conflict with the identity the row now holds', async () => {
    const later = Date.now() + 1_000_000;
    const row = (await table.getReplicatedRow('d1'))!;
    await table.markConflict('d1', {
      ...row.conflict!,
      detectedAt: later,
    });
    const events: CustomEvent[] = [];
    vi.stubGlobal('window', {
      dispatchEvent: (e: Event) => {
        events.push(e as CustomEvent);
        return true;
      },
    });

    const current = (await table.getReplicatedRow('d1')) as typeof row & { baseData: DogRow };
    const outcome = await reconcileDirtyRemoteRow(
      table,
      {},
      {
        id: 'd1',
        existing: current,
        remoteLocal: { id: 'd1', status: 'absent' },
        remoteServerVersion: 6,
      }
    );

    expect(outcome.conflict).toBe(true);
    const stored = (await table.getConflictToken('d1'))!;
    expect(stored.detectedAt).toBe(later + 1);
    const announced = events.find(e => e.type === 'replication:conflict');
    expect(announced?.detail).toMatchObject({ detectedAt: stored.detectedAt });
  });
});
