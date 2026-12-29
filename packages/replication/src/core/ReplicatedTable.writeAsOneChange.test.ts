import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MutationManager } from '../MutationManager';
import {
  PlainEntriesTable,
  resetForStaleRowTest,
  startStaleRowManager,
  teardownStaleRowTest,
} from '../test-utils/staleRowRefetchFixtures';

/** MYK9-3727: many writes made as one change tell the listeners once, after all are saved. */

class WritingTable extends PlainEntriesTable {
  async edit(id: string, status: string) {
    return this.writeAndQueue(
      id,
      { id, status, finalPlacement: null },
      { operation: 'UPDATE', payload: { id, status } }
    );
  }
}

const offlineServer = { from: () => ({}) } as unknown as SupabaseClient;
const settle = () => new Promise(resolve => setTimeout(resolve, 250));

describe('ReplicatedTable.writeAsOneChange', () => {
  let manager: MutationManager | undefined;
  let table: WritingTable;
  const queued = vi.fn();
  const rows = vi.fn();
  let unsubscribe: () => void;

  beforeEach(async () => {
    const tableName = await resetForStaleRowTest();
    table = new WritingTable(tableName);
    manager = startStaleRowManager(table, offlineServer).manager;
    vi.stubGlobal('navigator', { onLine: false });
    for (const id of ['1', '2', '3']) {
      await table.set(id, { id, status: 'entered', finalPlacement: null }, false, undefined, 1);
    }
    unsubscribe = table.subscribe(rows, { emitCurrent: false });
    await settle();
    rows.mockClear();
    queued.mockClear();
    window.addEventListener('replication:mutation-queued', queued);
  });

  afterEach(async () => {
    window.removeEventListener('replication:mutation-queued', queued);
    unsubscribe();
    vi.unstubAllGlobals();
    await teardownStaleRowTest(manager);
  });

  it('saves and queues every write but announces once, at the end', async () => {
    await table.writeAsOneChange(async () => {
      for (const id of ['1', '2', '3']) await table.edit(id, 'moved');
      await settle();
      expect(rows).not.toHaveBeenCalled();
      expect(queued).not.toHaveBeenCalled();
    });
    await settle();

    expect(queued).toHaveBeenCalledTimes(1);
    expect(rows.mock.calls.at(-1)![0]).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: '3', status: 'moved' })])
    );
    // One notice reaches a listener twice: the leading edge and the debounce's trailing one.
    expect(rows).toHaveBeenCalledTimes(2);
    expect(await manager!.getPendingCount()).toBe(3);
  });

  it('still announces what was saved when the batch throws', async () => {
    await expect(
      table.writeAsOneChange(async () => {
        await table.edit('1', 'moved');
        throw new Error('stop');
      })
    ).rejects.toThrow('stop');
    await settle();

    expect(queued).toHaveBeenCalledTimes(1);
    expect(rows).toHaveBeenCalled();
  });

  it('says nothing when nothing was written', async () => {
    await table.writeAsOneChange(async () => undefined);
    await settle();

    expect(queued).not.toHaveBeenCalled();
    expect(rows).not.toHaveBeenCalled();
  });
});
