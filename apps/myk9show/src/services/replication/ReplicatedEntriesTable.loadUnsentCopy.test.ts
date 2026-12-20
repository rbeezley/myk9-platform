/**
 * MYK9-3169 through the REAL entries table and queue: a saved check-in and score go back
 * through the table's own write path, reach the server as the ringside RPC, and loading the
 * same file again sends nothing.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { databaseManager, MutationManager } from '@myk9/replication';
import type { PendingMutation } from '@myk9/replication';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';
import { loadUnsentCopy, parseUnsentCopy } from '@/features/unsent-copy/loadUnsentCopy';
import { entryToSupabaseRow, rowToEntry, type EntryRow } from './ReplicatedEntriesTable.mapper';
import { RINGSIDE_RPC_COLUMNS } from './ringsideEntryRpc';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const ID = 'entry-1';
const AUTH = 'secretary';

const seed = {
  id: ID,
  showId: 'show-1',
  classId: 'class-1',
  dogId: 'dog-1',
  armband: '200',
  entryStatus: 'confirmed',
  checkInStatus: 'no-status',
} as ReplicatedEntry;

const saved = (id: string, fields: Record<string, unknown>, serverVersion = 1) =>
  ({
    id,
    authUserId: AUTH,
    tableName: 'entries',
    operation: 'UPDATE',
    rowId: ID,
    data: { id: ID, ...fields },
    rpc: { name: 'ringside_update_entry', fields },
    timestamp: 1,
    retries: 0,
    status: 'pending',
    serverVersion,
  }) as PendingMutation;

describe('loading a saved copy through the real write path (MYK9-3169)', () => {
  let table: ReplicatedEntriesTable;
  let manager: MutationManager;
  let rpcFields: Record<string, unknown>[];
  let version: number;

  beforeEach(async () => {
    await databaseManager.reset();
    rpcFields = [];
    version = 1;
    const rpc = vi.fn(async (_name: string, args: { p_fields: Record<string, unknown> }) => {
      rpcFields.push(args.p_fields);
      version += 1;
      return { data: version, error: null };
    });
    const client = { rpc } as unknown as SupabaseClient;
    manager = new MutationManager(client, {
      retryBackoffBase: 60_000,
      getCurrentUserId: async () => AUTH,
      getCurrentUploadContext: async () => ({ authUserId: AUTH, supabaseClient: client }),
    });
    table = new ReplicatedEntriesTable();
    table.setMutationManager(manager);
    await table.clearCache();
    await table.batchSet([seed], new Map([[ID, 1]]));
  });

  afterEach(async () => {
    manager.destroy();
    await databaseManager.reset();
  });

  const load = async (changes: PendingMutation[]) => {
    const parsed = parseUnsentCopy(
      JSON.stringify({
        format: 'myk9-unsent-work',
        version: 1,
        savedAt: '2026-12-20T00:00:00Z',
        accountId: AUTH,
        changes,
      }),
      AUTH
    );
    if (!parsed.ok) throw new Error(parsed.reason);
    return loadUnsentCopy(parsed.copy, table);
  };
  const settle = async () =>
    vi.waitFor(async () => expect(await manager.getPendingCount()).toBe(0));

  it('restores the check-in and score as ONE ringside RPC, and a second load sends nothing', async () => {
    const first = await load([
      saved('m1', { check_in_status: 'checked-in' }),
      saved('m2', { check_in_status: 'completed', is_scored: true, result_status: 'qualified' }),
    ]);
    expect(first).toEqual({
      loaded: 2,
      alreadyHere: 0,
      skipped: 0,
      newer: 0,
      failed: 0,
      newerIds: [],
      failedIds: [],
    });
    const row = await table.get(ID);
    expect(row?.checkInStatus).toBe('completed');
    expect(row?.resultStatus).toBe('qualified');

    await settle();
    expect(rpcFields).toEqual([
      { check_in_status: 'completed', is_scored: true, result_status: 'qualified' },
    ]);

    const second = await load([
      saved('m1', { check_in_status: 'checked-in' }),
      saved('m2', { check_in_status: 'completed', is_scored: true, result_status: 'qualified' }),
    ]);
    expect(second).toEqual({
      loaded: 0,
      alreadyHere: 2,
      skipped: 0,
      newer: 0,
      failed: 0,
      newerIds: [],
      failedIds: [],
    });
    expect(await manager.getPendingCount()).toBe(0);
    expect(rpcFields).toHaveLength(1);
  });

  it('keeps a null clear of score-detail columns, and reloading after a server pull sends nothing', async () => {
    // A row as the server returns it: the detail columns hold values, then a reset clears them.
    await table.batchSet(
      [{ ...seed, area1_time_seconds: 12.5, total_correct_finds: 2, totalScore: 100 }],
      new Map([[ID, 2]])
    );
    const clear = {
      area1_time_seconds: null,
      total_correct_finds: null,
      total_score: null,
      is_scored: false,
    };
    expect(await load([saved('m1', clear, 2)])).toEqual({
      loaded: 1,
      alreadyHere: 0,
      skipped: 0,
      newer: 0,
      failed: 0,
      newerIds: [],
      failedIds: [],
    });
    await settle();
    expect(rpcFields).toEqual([clear]);

    // The server's copy comes back with nulls, which the mapper reads as missing keys.
    await table.batchSet(
      [rowToEntry({ id: ID, show_id: 'show-1', is_scored: false } as unknown as EntryRow)],
      new Map([[ID, 5]])
    );
    expect(await load([saved('m1', clear)])).toEqual({
      loaded: 0,
      alreadyHere: 1,
      skipped: 0,
      newer: 0,
      failed: 0,
      newerIds: [],
      failedIds: [],
    });
    expect(rpcFields).toHaveLength(1);
  });

  it('updates total_score even when the row carries a stale points alias, and stays on the RPC', async () => {
    await table.batchSet([{ ...seed, totalScore: 100, totalPoints: 100 }], new Map([[ID, 2]]));
    await load([saved('m1', { total_score: 95 }, 2)]);
    await settle();
    expect(rpcFields).toEqual([{ total_score: 95 }]);
    const row = await table.get(ID);
    expect(entryToSupabaseRow(row as ReplicatedEntry).total_score).toBe(95);
  });

  it('treats the same instant in two timestamp formats as already here', async () => {
    await table.batchSet(
      [{ ...seed, scoringCompletedAt: '2026-12-20T15:30:00.120+00:00' }],
      new Map([[ID, 2]])
    );
    const summary = await load([
      saved('m1', { scoring_completed_at: '2026-12-20T15:30:00.12Z' }, 2),
    ]);
    expect(summary.alreadyHere).toBe(1);
    expect(rpcFields).toHaveLength(0);
  });

  it('can load every ringside column the app writes, or says plainly it cannot', async () => {
    for (const column of RINGSIDE_RPC_COLUMNS) {
      const value = /_at$|_time$/.test(column)
        ? '2026-12-20T15:30:00.000Z'
        : /^(is_|has_)/.test(column)
          ? true
          : /(status|reason|notes|signature)$/.test(column)
            ? 'x'
            : 7;
      await settle();
      const current = (await table.getReplicatedRow(ID))?.serverVersion;
      const summary = await load([saved(`c-${column}`, { [column]: value }, current)]);
      // Either it is written (and reads back as saved) or it is refused: never a silent no-op.
      expect(summary.loaded + summary.failed + summary.alreadyHere).toBe(1);
      if (summary.loaded === 1) {
        const row = entryToSupabaseRow((await table.get(ID)) as ReplicatedEntry);
        expect(row[column]).toBeDefined();
      }
    }
  });

  it('leaves an entry alone when the server has moved on since the copy, and lists it', async () => {
    await table.batchSet(
      [{ ...seed, checkInStatus: 'checked-in', totalScore: 80 }],
      new Map([[ID, 4]])
    );
    const summary = await load([
      saved('m1', { check_in_status: 'completed', is_scored: true, total_score: 90 }, 2),
    ]);
    expect(summary).toMatchObject({ loaded: 0, newer: 1, newerIds: [ID] });
    expect(await manager.getPendingCount()).toBe(0);
    expect((await table.get(ID))?.checkInStatus).toBe('checked-in');
  });

  it('leaves an entry alone while it holds a waiting change of its own', async () => {
    await table.updateCheckInStatus(ID, 'checked-in');
    const summary = await load([saved('m1', { check_in_status: 'completed' }, 1)]);
    expect(summary).toMatchObject({ loaded: 0, newer: 1 });
    expect((await table.get(ID))?.checkInStatus).toBe('checked-in');
  });

  it('keeps is_scored on the RPC when a corrected score changes only some columns', async () => {
    await table.batchSet(
      [{ ...seed, isScored: true, totalScore: 80, resultStatus: 'qualified' }],
      new Map([[ID, 2]])
    );
    const fields = { is_scored: true, total_score: 90, result_status: 'qualified' };
    await load([saved('m1', fields, 2)]);
    await settle();
    expect(rpcFields).toEqual([fields]);
  });

  it('refuses a saved change that has no server version to check against', async () => {
    const change = saved('m1', { check_in_status: 'completed' });
    delete change.serverVersion;
    const summary = await load([change]);
    expect(summary).toMatchObject({ loaded: 0, newer: 1 });
  });
});
