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

const saved = (id: string, fields: Record<string, unknown>) =>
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
  }) as PendingMutation;

const file = JSON.stringify({
  format: 'myk9-unsent-work',
  version: 1,
  savedAt: '2026-12-20T00:00:00Z',
  accountId: AUTH,
  changes: [
    saved('m1', { check_in_status: 'checked-in' }),
    saved('m2', { is_scored: true, result_status: 'qualified' }),
  ],
});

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

  it('restores the check-in and score, sends them as the ringside RPC, and a second load sends nothing', async () => {
    const parsed = parseUnsentCopy(file, AUTH);
    if (!parsed.ok) throw new Error(parsed.reason);

    const first = await loadUnsentCopy(parsed.copy, table);
    expect(first).toEqual({ loaded: 2, alreadyHere: 0, skipped: 0, failed: 0 });
    const row = await table.get(ID);
    expect(row?.checkInStatus).toBe('checked-in');
    expect(row?.resultStatus).toBe('qualified');

    await vi.waitFor(() => expect(rpcFields.length).toBeGreaterThanOrEqual(1));
    const sentFields = Object.assign({}, ...rpcFields);
    expect(sentFields.check_in_status).toBe('checked-in');
    expect(sentFields.result_status).toBe('qualified');
    await vi.waitFor(async () => expect(await manager.getPendingCount()).toBe(0));

    const sent = rpcFields.length;
    const second = await loadUnsentCopy(parsed.copy, table);
    expect(second).toEqual({ loaded: 0, alreadyHere: 2, skipped: 0, failed: 0 });
    expect(await manager.getPendingCount()).toBe(0);
    expect(rpcFields).toHaveLength(sent);
  });
});
