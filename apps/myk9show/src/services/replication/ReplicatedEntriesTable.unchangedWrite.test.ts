/**
 * MYK9-3761: a paper save is refused inside the write transaction, so a row that changed or
 * left after it was read is never written over and nothing is queued.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { databaseManager, MutationManager } from '@myk9/replication';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const seed = {
  id: 'entry-1',
  showId: 'show-1',
  classId: 'class-1',
  search_time_seconds: 40,
} as ReplicatedEntry;

const unchanged = (stored: ReplicatedEntry | undefined) => {
  if (stored?.search_time_seconds !== 40) throw new Error('changed');
};

describe('updateEntryWith assertStored', () => {
  let table: ReplicatedEntriesTable;
  let manager: MutationManager;

  beforeEach(async () => {
    await databaseManager.reset();
    const client = { rpc: vi.fn() } as unknown as SupabaseClient;
    manager = new MutationManager(client, {
      retryBackoffBase: 60_000,
      getCurrentUserId: async () => 'secretary',
      getCurrentUploadContext: async () => null,
    });
    table = new ReplicatedEntriesTable();
    table.setMutationManager(manager);
    await table.clearCache();
    await table.batchSet([seed], new Map([['entry-1', 1]]));
  });

  afterEach(async () => {
    manager.destroy();
    await databaseManager.reset();
  });

  /** Runs `between` after the row is read and before the write transaction. */
  function interrupt(between: () => Promise<unknown>) {
    const spied = table as unknown as { writeAndQueue: (...args: unknown[]) => Promise<unknown> };
    const write = spied.writeAndQueue.bind(table);
    vi.spyOn(spied, 'writeAndQueue').mockImplementation(async (...args) => {
      await between();
      return write(...args);
    });
  }

  const save = () => table.updateEntryWith('entry-1', () => ({ total_faults: 1 }), unchanged);

  it('rejects a write over a row that changed after it was read, and queues nothing', async () => {
    interrupt(() => table.set('entry-1', { ...seed, search_time_seconds: 41 }));

    await expect(save()).rejects.toThrow('changed');

    const row = await table.get('entry-1');
    expect(row?.search_time_seconds).toBe(41);
    expect(row?.total_faults).toBeUndefined();
    expect(await manager.getPendingCount()).toBe(0);
  });

  it('rejects a write over a check-in that changed meanwhile, though the score did not', async () => {
    interrupt(() => table.set('entry-1', { ...seed, check_in_status: 'at-gate' }));

    await expect(save()).rejects.toThrow('changed while it was being saved');

    expect((await table.get('entry-1'))?.check_in_status).toBe('at-gate');
    expect(await manager.getPendingCount()).toBe(0);
  });

  it('rejects a write whose row has gone, and queues nothing', async () => {
    interrupt(() => table.clearCache());

    await expect(save()).rejects.toThrow('changed');

    expect(await manager.getPendingCount()).toBe(0);
  });

  it('writes and queues when the row did not change', async () => {
    await save();

    expect((await table.get('entry-1'))?.total_faults).toBe(1);
    expect(await manager.getPendingCount()).toBe(1);
  });
});
