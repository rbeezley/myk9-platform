import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedTable } from './core/ReplicatedTable';
import { syncReplicatedTable, type SyncReplicatedTableAdapter } from './syncReplicatedTable';
import { parseUpdatedAtMs } from './parseUpdatedAt';
import { resetChangeProbeReads, type ChangeProbeAnswer } from './changeProbeSkip';
import { resetRemoteCountCadenceForTests } from './remoteCountCadence';
import type { SyncOptions, SyncResult } from './types';

interface LocalRow {
  id: string;
  name: string;
}
interface RemoteRow {
  id: string;
  name: string;
  updated_at?: number;
}

class TestTable extends ReplicatedTable<LocalRow> {
  async sync(_scope: string, _options?: Partial<SyncOptions>): Promise<SyncResult> {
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

const BUFFER = 60_000;
const W = 10_000_000; // the watermark the replica holds (server ms)

function adapterFor(rows: RemoteRow[], mustRead?: () => boolean, coversMore?: () => boolean) {
  const adapter: SyncReplicatedTableAdapter<RemoteRow, LocalRow> = {
    fetchRemoteRows: vi.fn(async () => rows),
    getRemoteRowCount: vi.fn(async () => 1),
    getRemoteId: r => r.id,
    getRemoteUpdatedAt: r => parseUpdatedAtMs(r.updated_at),
    toLocalRow: r => ({ id: r.id, name: r.name }),
    ...(mustRead ? { mustReadDespiteChangeProbe: mustRead } : {}),
    ...(coversMore ? { changeProbeCoversMoreThanRead: coversMore } : {}),
  };
  return adapter;
}

const probe = (over: Partial<ChangeProbeAnswer> = {}): ChangeProbeAnswer => ({
  watermark: W,
  changed: false,
  serverNow: W + BUFFER,
  account: 'user-a',
  ...over,
});

describe('syncReplicatedTable change probe (MYK9-3017)', () => {
  let table: TestTable;

  beforeEach(async () => {
    resetChangeProbeReads();
    resetRemoteCountCadenceForTests();
    const { databaseManager } = await import('./core/DatabaseManager');
    await databaseManager.reset();
    table = new TestTable(`probe_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    await table.set('1', { id: '1', name: 'Kept' });
    await table.updateSyncMetadata({ lastIncrementalSyncAt: W, lastFullSyncAt: Date.now() });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const sync = (adapter: SyncReplicatedTableAdapter<RemoteRow, LocalRow>, p?: ChangeProbeAnswer) =>
    syncReplicatedTable(
      table,
      adapter,
      {},
      {
        incrementalBufferMs: BUFFER,
        ...(p ? { changeProbe: p } : {}),
      }
    );

  it('reads once to settle, then skips the delta read while the probe says nothing moved', async () => {
    const adapter = adapterFor([]);
    const first = await sync(adapter, probe());
    expect(first.success).toBe(true);
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(1);

    const second = await sync(adapter, probe({ serverNow: W + BUFFER + 5_000 }));
    expect(second.success).toBe(true);
    expect(second.operation).toBe('incremental-sync');
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(1);
    // The skipped pass changed nothing the device holds.
    expect(await table.get('1')).toEqual(expect.objectContaining({ name: 'Kept' }));
  });

  it('reads when the probe says something moved', async () => {
    const adapter = adapterFor([]);
    await sync(adapter, probe());
    await sync(adapter, probe({ changed: true }));
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(2);
  });

  it('keeps reading until a read has started past the buffer, in server time', async () => {
    const adapter = adapterFor([]);
    await sync(adapter, probe({ serverNow: W + BUFFER - 1 }));
    await sync(adapter, probe({ serverNow: W + BUFFER - 1 }));
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(2);
  });

  it('reads with no probe, a probe for another watermark, or another account', async () => {
    const adapter = adapterFor([]);
    await sync(adapter, probe());
    await sync(adapter);
    await sync(adapter, probe({ watermark: W - 1 }));
    await sync(adapter, probe({ account: 'user-b' }));
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(4);
  });

  it('reads when the adapter still owes work', async () => {
    let owed = true;
    const adapter = adapterFor([], () => owed);
    await sync(adapter, probe());
    await sync(adapter, probe());
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(2);
    owed = false;
    await sync(adapter, probe());
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(2);
  });

  it('never skips a full sync', async () => {
    const adapter = adapterFor([{ id: '1', name: 'Kept', updated_at: W }]);
    await sync(adapter, probe());
    await syncReplicatedTable(
      table,
      adapter,
      {},
      {
        incrementalBufferMs: BUFFER,
        forceFullSync: true,
        changeProbe: probe(),
      }
    );
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(2);
  });

  it('records nothing from a failed read, so the next pass reads again', async () => {
    const adapter = adapterFor([]);
    vi.mocked(adapter.fetchRemoteRows).mockRejectedValueOnce(new Error('network'));
    const failed = await sync(adapter, probe());
    expect(failed.success).toBe(false);
    await sync(adapter, probe());
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(2);
  });
});

describe('syncReplicatedTable probe wider than the read (MYK9-3198)', () => {
  let table: TestTable;
  const watermark = async () => (await table.getSyncMetadata())?.lastIncrementalSyncAt;

  beforeEach(async () => {
    resetChangeProbeReads();
    resetRemoteCountCadenceForTests();
    const { databaseManager } = await import('./core/DatabaseManager');
    await databaseManager.reset();
    table = new TestTable(`probe_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    await table.set('1', { id: '1', name: 'Kept' });
    await table.updateSyncMetadata({ lastIncrementalSyncAt: W, lastFullSyncAt: Date.now() });
  });

  const sync = (
    adapter: SyncReplicatedTableAdapter<RemoteRow, LocalRow>,
    p: ChangeProbeAnswer,
    over: Partial<SyncOptions> = {}
  ) =>
    syncReplicatedTable(
      table,
      adapter,
      {},
      { incrementalBufferMs: BUFFER, changeProbe: p, ...over }
    );

  it('moves the watermark to the probe clock when the narrower read comes back empty', async () => {
    const adapter = adapterFor([], undefined, () => true);
    await sync(adapter, probe({ changed: true, serverNow: W + 10 * BUFFER }));
    expect(await watermark()).toBe(W + 10 * BUFFER);
  });

  it('moves it even when the buffered read re-returns the row that set the watermark', async () => {
    const adapter = adapterFor([{ id: '1', name: 'Kept', updated_at: W }], undefined, () => true);
    await sync(adapter, probe({ changed: true, serverNow: W + 10 * BUFFER }));
    expect(await watermark()).toBe(W + 10 * BUFFER);
  });

  it('leaves the watermark alone when the probe covers exactly what the read does', async () => {
    const adapter = adapterFor([], undefined, () => false);
    await sync(adapter, probe({ changed: true, serverNow: W + 10 * BUFFER }));
    expect(await watermark()).toBe(W);
    const plain = adapterFor([]);
    await sync(plain, probe({ changed: true, serverNow: W + 10 * BUFFER }));
    expect(await watermark()).toBe(W);
  });

  it('leaves the watermark alone when the read returned rows, or the probe said nothing moved', async () => {
    const withRow = adapterFor(
      [{ id: '2', name: 'New', updated_at: W + 5 }],
      undefined,
      () => true
    );
    await sync(withRow, probe({ changed: true, serverNow: W + 10 * BUFFER }));
    expect(await watermark()).toBe(W + 5);
    const quiet = adapterFor([], undefined, () => true);
    await sync(quiet, probe({ changed: false, serverNow: W + 10 * BUFFER }));
    expect(await watermark()).toBe(W + 5);
  });

  it('never moves it on a full sync or for a probe about another watermark', async () => {
    const adapter = adapterFor([], undefined, () => true);
    await sync(adapter, probe({ changed: true, serverNow: W + 10 * BUFFER }), {
      forceFullSync: true,
    });
    expect(await watermark()).not.toBe(W + 10 * BUFFER);
    const before = await watermark();
    await sync(adapter, probe({ changed: true, watermark: W - 1, serverNow: W + 20 * BUFFER }));
    expect(await watermark()).toBe(before);
  });

  it('settles afterwards: the next quiet probe skips the read', async () => {
    const adapter = adapterFor([], undefined, () => true);
    await sync(adapter, probe({ changed: true, serverNow: W + 10 * BUFFER }));
    const w = (await watermark()) as number;
    await sync(adapter, probe({ watermark: w, changed: false, serverNow: w + BUFFER }));
    await sync(adapter, probe({ watermark: w, changed: false, serverNow: w + 2 * BUFFER }));
    expect(adapter.fetchRemoteRows).toHaveBeenCalledTimes(2);
  });
});
