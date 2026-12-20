import type { IDBPDatabase } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import type { Logger } from './dependencies';
import { MutationManager } from './MutationManager';
import { createMutationManagerTestDb } from './test-utils/createMutationManagerTestDb';

const RPC = 'ringside_update_entry';
const AUTH_USER_ID = 'same-row-order-user';

interface RpcArgs {
  p_entry_id: string;
  p_fields: Record<string, unknown>;
  p_expected_version: number | null;
}

/**
 * A server with ringside_update_entry's contract: optimistic concurrency on the
 * version, and an idempotent replay when the row already holds every sent field.
 * The first request commits but never answers, as a saturated database does
 * when the device gives up waiting.
 */
function slowFirstAnswerServer(startVersion: number) {
  const rows = new Map<string, { version: number; row: Record<string, unknown> }>();
  const sent: Array<{ fields: string[]; expected: number | null; conflict: boolean }> = [];
  const rpc = vi.fn((_name: string, args: RpcArgs) => {
    const state = rows.get(args.p_entry_id) ?? { version: startVersion, row: {} };
    rows.set(args.p_entry_id, state);
    const fields = Object.keys(args.p_fields);
    if (args.p_expected_version !== null && args.p_expected_version !== state.version) {
      const replay = Object.entries(args.p_fields).every(([k, v]) => state.row[k] === v);
      sent.push({ fields, expected: args.p_expected_version, conflict: !replay });
      if (replay) return Promise.resolve({ data: state.version, error: null, status: 200 });
      return Promise.resolve({
        data: null,
        error: { code: '40001', message: 'Version conflict', details: String(state.version) },
        status: 409,
      });
    }
    sent.push({ fields, expected: args.p_expected_version, conflict: false });
    Object.assign(state.row, args.p_fields);
    state.version += 1;
    if (sent.length === 1) return new Promise(() => {});
    return Promise.resolve({ data: state.version, error: null, status: 200 });
  });
  return { rows, sent, rpc };
}

function createLogger(): Logger {
  return { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
}

/**
 * MYK9-3263. The scoresheet's Start moves the dog in ring, then Save queues the
 * score, both on one entry. When the in-ring write commits but its answer is
 * lost, the score must wait for it: sent early, it carries the old version,
 * conflicts with the device's own write, and keeps re-sending that version.
 */
describe('MutationManager: later writes to a row wait for earlier ones (MYK9-3263)', () => {
  let db: IDBPDatabase;
  let manager: MutationManager;

  beforeEach(async () => {
    db = await createMutationManagerTestDb(`same-row-order-${crypto.randomUUID()}`, {
      includeSyncMetadata: true,
    });
    vi.spyOn(databaseManager, 'getDatabase').mockResolvedValue(db);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-19T20:22:57.000Z'));
    Object.defineProperty(globalThis, 'localStorage', {
      value: { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: { dispatchEvent: vi.fn() },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  });

  afterEach(() => {
    manager.destroy();
    db.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function queue(rowId: string, fields: Record<string, unknown>) {
    await manager.queueMutation(
      'entries',
      'UPDATE',
      rowId,
      { id: rowId },
      undefined,
      3,
      { name: RPC, fields },
      false
    );
  }

  async function pass() {
    const upload = manager.uploadPendingMutations();
    await vi.advanceTimersByTimeAsync(20_000);
    await upload;
  }

  it('sends the score only after the in-ring write is acknowledged, with no conflict', async () => {
    const server = slowFirstAnswerServer(3);
    const supabase = { rpc: server.rpc } as never;
    manager = new MutationManager(supabase, {
      logger: createLogger(),
      getCurrentUserId: async () => AUTH_USER_ID,
      getCurrentUploadContext: async () => ({ authUserId: AUTH_USER_ID, supabaseClient: supabase }),
    });
    await queue('entry-25', { check_in_status: 'in-ring' });
    await queue('entry-25', { is_scored: true, result_status: 'qualified' });

    for (let i = 0; i < 4; i += 1) await pass();

    expect(server.sent).toEqual([
      { fields: ['check_in_status'], expected: 3, conflict: false },
      { fields: ['check_in_status'], expected: 3, conflict: false },
      { fields: ['is_scored', 'result_status'], expected: 4, conflict: false },
    ]);
    expect(server.rows.get('entry-25')).toEqual({
      version: 5,
      row: { check_in_status: 'in-ring', is_scored: true, result_status: 'qualified' },
    });
    expect(await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).toHaveLength(0);
    expect(await db.getAll(REPLICATION_STORES.FAILED_MUTATIONS)).toHaveLength(0);
  });

  it('does not hold a write to another row behind a row that is waiting', async () => {
    const server = slowFirstAnswerServer(3);
    const supabase = { rpc: server.rpc } as never;
    manager = new MutationManager(supabase, {
      logger: createLogger(),
      getCurrentUserId: async () => AUTH_USER_ID,
      getCurrentUploadContext: async () => ({ authUserId: AUTH_USER_ID, supabaseClient: supabase }),
    });
    await queue('entry-25', { check_in_status: 'in-ring' });
    await queue('entry-26', { is_scored: true });

    await pass();

    expect(server.sent.slice(0, 2)).toEqual([
      { fields: ['check_in_status'], expected: 3, conflict: false },
      { fields: ['is_scored'], expected: 3, conflict: false },
    ]);
  });

  it('lets the score go when the earlier write to its row is refused for good', async () => {
    const sent: string[][] = [];
    const rpc = vi.fn((_name: string, args: RpcArgs) => {
      const fields = Object.keys(args.p_fields);
      sent.push(fields);
      if (fields.includes('check_in_status')) {
        return Promise.resolve({
          data: null,
          error: { code: '42501', message: 'Not authorized to update entry' },
          status: 403,
        });
      }
      return Promise.resolve({ data: 4, error: null, status: 200 });
    });
    const supabase = { rpc } as never;
    manager = new MutationManager(supabase, {
      logger: createLogger(),
      getCurrentUserId: async () => AUTH_USER_ID,
      getCurrentUploadContext: async () => ({ authUserId: AUTH_USER_ID, supabaseClient: supabase }),
    });
    await queue('entry-25', { check_in_status: 'in-ring' });
    await queue('entry-25', { is_scored: true });

    await manager.uploadPendingMutations();

    expect(sent).toEqual([['check_in_status'], ['is_scored']]);
    expect(await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).toHaveLength(0);
    expect(await db.getAll(REPLICATION_STORES.FAILED_MUTATIONS)).toHaveLength(1);
  });

  function managerWith(rpc: unknown, extra: Record<string, unknown> = {}) {
    const supabase = { rpc, ...extra } as never;
    manager = new MutationManager(supabase, {
      logger: createLogger(),
      maxOccAttempts: 1,
      getCurrentUserId: async () => AUTH_USER_ID,
      getCurrentUploadContext: async () => ({ authUserId: AUTH_USER_ID, supabaseClient: supabase }),
    });
  }

  function ringside(id: string, fields: Record<string, unknown>, overrides = {}) {
    return {
      id,
      authUserId: AUTH_USER_ID,
      tableName: 'entries',
      operation: 'UPDATE' as const,
      rowId: 'entry-25',
      data: { id: 'entry-25' },
      timestamp: Date.now(),
      retries: 0,
      status: 'pending' as const,
      serverVersion: 3,
      rpc: { name: RPC, fields },
      ...overrides,
    };
  }

  it("does not hold the current judge's score behind another user's queued write", async () => {
    const sent: string[][] = [];
    const rpc = vi.fn((_name: string, args: RpcArgs) => {
      sent.push(Object.keys(args.p_fields));
      return Promise.resolve({ data: 4, error: null, status: 200 });
    });
    managerWith(rpc);
    await db.put(
      REPLICATION_STORES.PENDING_MUTATIONS,
      ringside(
        'foreign',
        { check_in_status: 'in-ring' },
        { authUserId: 'previous-user', timestamp: 1 }
      )
    );
    await queue('entry-25', { is_scored: true });

    await manager.uploadPendingMutations();

    expect(sent).toEqual([['is_scored']]);
    expect((await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).map(m => m.id)).toEqual([
      'foreign',
    ]);
  });

  it('lets the score go when the earlier write is parked at the version-conflict cap', async () => {
    const sent: string[][] = [];
    const rpc = vi.fn((_name: string, args: RpcArgs) => {
      const fields = Object.keys(args.p_fields);
      sent.push(fields);
      if (fields.includes('check_in_status')) {
        return Promise.resolve({
          data: null,
          error: { code: '40001', message: 'Version conflict', details: '9' },
          status: 409,
        });
      }
      return Promise.resolve({ data: 10, error: null, status: 200 });
    });
    managerWith(rpc);
    await queue('entry-25', { check_in_status: 'in-ring' });
    await queue('entry-25', { is_scored: true });

    await manager.uploadPendingMutations();

    expect(sent).toEqual([['check_in_status'], ['is_scored']]);
    expect(await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).toHaveLength(0);
    expect(await db.getAll(REPLICATION_STORES.FAILED_MUTATIONS)).toHaveLength(1);
  });

  it('keeps the hold when an unrelated direct write to the same entry uploads in between', async () => {
    const sent: string[][] = [];
    const rpc = vi.fn((_name: string, args: RpcArgs) => {
      const fields = Object.keys(args.p_fields);
      sent.push(fields);
      if (fields.includes('check_in_status')) {
        return Promise.resolve({
          data: null,
          error: { code: '', message: 'internal' },
          status: 500,
        });
      }
      return Promise.resolve({ data: 4, error: null, status: 200 });
    });
    // A direct UPDATE filters on id and version, then selects the row back.
    const filtered: Record<string, unknown> = {
      select: () => Promise.resolve({ data: [{ id: 'entry-25', version: 4 }], error: null }),
    };
    filtered.eq = () => filtered;
    const from = vi.fn(() => ({ update: () => filtered }));
    managerWith(rpc, { from });
    const t = Date.now();
    await db.put(
      REPLICATION_STORES.PENDING_MUTATIONS,
      ringside('in-ring', { check_in_status: 'in-ring' }, { timestamp: t })
    );
    await db.put(REPLICATION_STORES.PENDING_MUTATIONS, {
      ...ringside('desk', {}, { timestamp: t + 1 }),
      rpc: undefined,
      data: { id: 'entry-25', notes: 'desk' },
    });
    await db.put(
      REPLICATION_STORES.PENDING_MUTATIONS,
      ringside('score', { is_scored: true }, { timestamp: t + 2 })
    );

    await manager.uploadPendingMutations();

    expect(from).toHaveBeenCalled();
    expect(sent).toEqual([['check_in_status']]);
    expect((await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).map(m => m.id).sort()).toEqual([
      'in-ring',
      'score',
    ]);
  });
});
