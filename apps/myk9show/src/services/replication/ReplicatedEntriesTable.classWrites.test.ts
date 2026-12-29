/**
 * MYK9-3728: the writes a class's completion must upload after: every queued AND refused entry
 * write of that class, and no other class's.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@myk9/core', () => ({ logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn() },
}));

import { ReplicatedEntriesTable } from './ReplicatedEntriesTable';

const write = (id: string, tableName: string, rowId: string) => ({ id, tableName, rowId });

describe('queuedWriteIdsForClass', () => {
  it('returns the queued and refused entry writes of that class only', async () => {
    const table = new ReplicatedEntriesTable();
    // Only the two queue reads are used; attaching a whole manager is not under test.
    Object.assign(table, {
      mutationManager: {
        getPendingMutationsForTable: vi.fn(async () => [
          write('pending-mine', 'entries', 'e1'),
          write('pending-other', 'entries', 'e9'),
        ]),
        getFailedMutations: vi.fn(async () => [
          write('failed-mine', 'entries', 'e2'),
          write('failed-class', 'classes', 'e1'),
        ]),
      },
    });
    vi.spyOn(table, 'getEntriesByClass').mockResolvedValue([{ id: 'e1' }, { id: 'e2' }] as never);

    await expect(table.queuedWriteIdsForClass('class-1')).resolves.toEqual([
      'pending-mine',
      'failed-mine',
    ]);
  });
});
