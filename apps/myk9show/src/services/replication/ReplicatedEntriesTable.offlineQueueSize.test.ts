/**
 * MYK9-3135: how many unsent changes a two-day show entered wholly offline leaves on the
 * laptop, counted by driving the real entries table (no network, nothing is ever sent).
 * Each write is one queued change; nothing merges changes to the same row while offline.
 * Measured 2026-12-17: 150 dogs, no re-sort = 660 unsent; 300 dogs, 1 re-sort = 1,620;
 * 600 dogs, 3 re-sorts = 4,440. The old limit of 1,000 refused saves at about dog 227 of 300.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  databaseManager,
  MutationManager,
  QUEUE_WARNING_THRESHOLD,
  REPLICATION_STORES,
} from '@myk9/replication';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: vi.fn(), from: vi.fn() },
}));

const CLASS_SIZE = 10;
const PLACED_PER_CLASS = 4;

async function seedEntries(table: ReplicatedEntriesTable, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = `entry-${i}`;
    const row: ReplicatedEntry = {
      id,
      classId: `class-${Math.floor(i / CLASS_SIZE)}`,
      showId: 'show-1',
      armband: String(100 + i),
      status: 'registered',
      checkInStatus: 'no-status',
      check_in_status: 'no-status',
    };
    await table.set(id, row, false, undefined, undefined, {
      allowColdInsert: 'test fixture standing in for the sync download',
    });
    ids.push(id);
  }
  return ids;
}

/** One entry's day at the table: the writes the secretary and ring steward make for a dog. */
async function runOneDog(
  table: ReplicatedEntriesTable,
  id: string,
  indexInClass: number,
  resorts: number
): Promise<void> {
  await table.updateCheckInStatus(id, 'checked-in');
  for (let r = 0; r <= resorts; r++) {
    await table.updateEntry(id, { runOrder: indexInClass + 1 + r });
  }
  // The same write transitionToInRing makes, on this test's table (that helper uses the global one).
  await table.updateEntryWith(id, () => ({
    checkInStatus: 'in-ring',
    check_in_status: 'in-ring',
    ring_entry_time: new Date().toISOString(),
  }));
  await table.updateEntry(id, {
    result_status: 'qualified',
    resultStatus: 'qualified',
    is_scored: true,
    isScored: true,
    search_time_seconds: 60,
    searchTimeSeconds: 60,
    checkInStatus: 'completed',
    check_in_status: 'completed',
  });
  if (indexInClass < PLACED_PER_CLASS)
    await table.updateEntry(id, { finalPlacement: String(indexInClass + 1) });
}

describe('offline unsent-change count for a two-day show (MYK9-3135)', () => {
  let table: ReplicatedEntriesTable;
  let manager: MutationManager;
  beforeEach(async () => {
    await databaseManager.reset();
    // No internet: every upload fails at the network, so every change stays unsent.
    const client = {
      rpc: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
      from: vi.fn(() => {
        throw new TypeError('Failed to fetch');
      }),
    } as unknown as SupabaseClient;
    manager = new MutationManager(client, {
      retryBackoffBase: 3_600_000,
      getCurrentUserId: async () => 'secretary',
      getCurrentUploadContext: async () => ({ authUserId: 'secretary', supabaseClient: client }),
    });
    table = new ReplicatedEntriesTable();
    table.setMutationManager(manager);
    await table.clearCache();
  });

  afterEach(async () => {
    manager.destroy();
    await databaseManager.reset();
  });

  it.each([
    { entries: 150, resorts: 0, expected: 660 },
    { entries: 300, resorts: 1, expected: 1620 },
    { entries: 600, resorts: 3, expected: 4440 },
  ])(
    'a $entries-dog weekend (run order re-sorted $resorts more times) stays below the warning',
    async ({ entries, resorts, expected }) => {
      const ids = await seedEntries(table, entries);
      for (let i = 0; i < ids.length; i++) await runOneDog(table, ids[i]!, i % CLASS_SIZE, resorts);
      const db = await databaseManager.getDatabase('entries');
      const pending = await db.count(REPLICATION_STORES.PENDING_MUTATIONS);
      expect(pending).toBe(expected);
      expect(pending).toBeLessThan(QUEUE_WARNING_THRESHOLD);
    },
    300000
  );

  it('announces a large backlog at the warning size and still saves the change', async () => {
    const [id] = await seedEntries(table, 1);
    const db = await databaseManager.getDatabase('entries');
    const tx = db.transaction(REPLICATION_STORES.PENDING_MUTATIONS, 'readwrite');
    for (let i = 0; i < QUEUE_WARNING_THRESHOLD - 1; i++) {
      void tx.store.put({
        id: `filler-${i}`,
        authUserId: 'secretary',
        tableName: 'filler',
        operation: 'UPDATE',
        rowId: `f${i}`,
        data: {},
        timestamp: Date.now(),
        retries: 0,
        status: 'pending',
      });
    }
    await tx.done;
    const warned: number[] = [];
    const onWarning = (event: Event) => warned.push((event as CustomEvent).detail.count);
    window.addEventListener('replication:queue-warning', onWarning);
    try {
      await table.updateCheckInStatus(id!, 'checked-in');
      // The save that reaches the warning size warns, with that size.
      expect(warned).toEqual([QUEUE_WARNING_THRESHOLD]);
      await table.updateCheckInStatus(id!, 'at-gate');
      // The next save does not repeat it.
      expect(warned).toEqual([QUEUE_WARNING_THRESHOLD]);
    } finally {
      window.removeEventListener('replication:queue-warning', onWarning);
    }
    expect(await db.count(REPLICATION_STORES.PENDING_MUTATIONS)).toBe(QUEUE_WARNING_THRESHOLD + 1);
  });
});
