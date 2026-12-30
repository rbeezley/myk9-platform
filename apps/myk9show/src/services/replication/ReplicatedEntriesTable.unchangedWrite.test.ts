/**
 * MYK9-3761: a paper save decides from the row it read, so a row that changes before the write
 * lands must reject the write and queue nothing.
 */
import { databaseManager } from '@myk9/replication';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const seed = { id: 'entry-1', showId: 'show-1', classId: 'class-1' } as ReplicatedEntry;

describe('updateEntryWith onlyIfUnchanged', () => {
  let table: ReplicatedEntriesTable;

  beforeEach(async () => {
    await databaseManager.reset();
    table = new ReplicatedEntriesTable();
    await table.clearCache();
    await table.batchSet([seed], new Map([['entry-1', 1]]));
  });

  afterEach(async () => {
    await databaseManager.reset();
  });

  it('rejects a write over a row that changed after it was read', async () => {
    const spied = table as unknown as { writeAndQueue: (...args: unknown[]) => Promise<unknown> };
    const write = spied.writeAndQueue.bind(table);
    vi.spyOn(spied, 'writeAndQueue').mockImplementation(async (...args) => {
      await table.set('entry-1', { ...seed, search_time_seconds: 41 }, true);
      return write(...args);
    });

    await expect(
      table.updateEntryWith('entry-1', () => ({ total_faults: 1 }), { onlyIfUnchanged: true })
    ).rejects.toThrow('Concurrent modification');

    const row = await table.get('entry-1');
    expect(row?.search_time_seconds).toBe(41);
    expect(row?.total_faults).toBeUndefined();
  });

  it('writes when the row did not change', async () => {
    await table.updateEntryWith('entry-1', () => ({ total_faults: 1 }), { onlyIfUnchanged: true });

    expect((await table.get('entry-1'))?.total_faults).toBe(1);
  });
});
