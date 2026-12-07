/**
 * MYK9-2168: the clubs replica keeps rows per account. On a shared browser the
 * next account reads none of the previous account's clubs (a pending club
 * included), downloads its own in full even after a reload, and a visibility
 * prune never removes another account's rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedClubsTable } from '../ReplicatedClubsTable';
import { resetIdScanCadence } from '../idScanCadence';
import { supabase } from '@/services/database/supabaseClient';
import { createFakePostgrestTable } from '@/test/utils/fakePostgrestTable';

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: vi.fn(), auth: { getSession: vi.fn() } },
}));

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

/** Who the server answers as, and the clubs `clubs_select` lets each account see. */
const visibleTo: Record<string, { id: string; updated_at: string }[]> = {};
const session = { account: 'account-a' };

const clubRow = (id: string, updatedAt: string): Record<string, unknown> => ({
  id,
  name: `Club ${id}`,
  deleted_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: updatedAt,
});

/** Every read, the delta, the HEAD count and the id read, answers as `session.account`. */
function installServer(): void {
  vi.mocked(supabase.from).mockImplementation(((table: string) => {
    if (table !== 'clubs') throw new Error(`unexpected table ${table}`);
    const rows = (visibleTo[session.account] ?? []).map(r => clubRow(r.id, r.updated_at));
    return {
      select: (_cols: string, opts?: { head?: boolean }) => {
        if (opts?.head) {
          const headChain: Record<string, unknown> = {
            is: () => headChain,
            abortSignal: () => headChain,
            then: (resolve: (v: unknown) => unknown) =>
              resolve({ count: rows.length, error: null }),
          };
          return headChain;
        }
        return createFakePostgrestTable(rows).from();
      },
    };
  }) as unknown as typeof supabase.from);
}

/** Sign `account` in, for the table's owner checks and the session the sync reads. */
function signIn(table: ReplicatedClubsTable, account: string): void {
  session.account = account;
  vi.spyOn(table, 'getCurrentAuthUserId').mockResolvedValue(account);
  vi.mocked(supabase.auth.getSession).mockResolvedValue({
    data: { session: { user: { id: account } } },
  } as never);
}

const ids = async (table: ReplicatedClubsTable) => (await table.getAllClubs()).map(c => c.id);

describe('ReplicatedClubsTable account boundary (MYK9-2168)', () => {
  let table: ReplicatedClubsTable;

  beforeEach(async () => {
    resetIdScanCadence();
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    visibleTo['account-a'] = [
      { id: 'shared', updated_at: '2026-01-01T00:00:00.000Z' },
      // A's own pending club: the server hides it from B.
      { id: 'pending-a', updated_at: '2026-06-01T00:00:00.000Z' },
    ];
    visibleTo['account-b'] = [
      { id: 'shared', updated_at: '2026-01-01T00:00:00.000Z' },
      // Visible only to B and older than A's watermark: an incremental pass
      // from A's watermark would never fetch it.
      { id: 'only-b', updated_at: '2026-02-01T00:00:00.000Z' },
    ];
    installServer();
    table = new ReplicatedClubsTable();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it("after a reload, the next account reads none of the previous account's clubs and downloads its own in full", async () => {
    signIn(table, 'account-a');
    expect((await table.sync()).success).toBe(true);
    expect(await ids(table)).toEqual(['pending-a', 'shared']);

    // A reload: a new table instance over the same IndexedDB, B signed in.
    const reloaded = new ReplicatedClubsTable();
    signIn(reloaded, 'account-b');
    expect(await ids(reloaded)).toEqual([]);
    expect(await reloaded.get('pending-a')).toBeNull();

    const result = await reloaded.sync();
    expect(result.success).toBe(true);
    expect(result.operation).toBe('full-sync');
    expect((await ids(reloaded)).sort()).toEqual(['only-b', 'shared']);
    expect(await reloaded.get('pending-a')).toBeNull();
  });

  it("B's visibility prune removes none of A's rows", async () => {
    signIn(table, 'account-a');
    await table.sync();

    signIn(table, 'account-b');
    await table.sync();
    expect(await table.reconcileVisibility()).toBe(0);

    // A's pending club survives B's prune, still readable by A alone.
    signIn(table, 'account-a');
    expect(await table.get('pending-a')).not.toBeNull();
  });

  it('prunes nothing when the account changes while the visible ids are read', async () => {
    signIn(table, 'account-a');
    await table.sync();
    // A loses the pending club on the server, but B signs in mid-scan.
    visibleTo['account-a'] = visibleTo['account-a']!.filter(r => r.id !== 'pending-a');
    const owner = vi.spyOn(table, 'getCurrentAuthUserId');
    owner.mockResolvedValueOnce('account-a').mockResolvedValue('account-b');

    expect(await table.reconcileVisibility()).toBe(0);
    owner.mockResolvedValue('account-a');
    expect(await table.get('pending-a')).not.toBeNull();
  });

  it("A's unsent local edit is not readable by B", async () => {
    signIn(table, 'account-a');
    await table.set('draft-a', { id: 'draft-a', name: 'Draft', email: '', phone: '' }, true);

    signIn(table, 'account-b');
    expect(await table.get('draft-a')).toBeNull();
    expect(await ids(table)).toEqual([]);
  });

  it('reads no clubs while no account is settled', async () => {
    signIn(table, 'account-a');
    await table.sync();
    vi.spyOn(table, 'getCurrentAuthUserId').mockResolvedValue(null);
    expect(await ids(table)).toEqual([]);
  });

  it('a returning account downloads in full after requestFullSync, though it still owns the stamp', async () => {
    signIn(table, 'account-a');
    await table.sync();
    // While A was away it was granted a club whose updated_at did not move.
    visibleTo['account-a']!.push({ id: 'granted', updated_at: '2025-12-01T00:00:00.000Z' });

    expect((await table.sync()).operation).toBe('incremental-sync');
    expect(await table.get('granted')).toBeNull();

    table.requestFullSync();
    expect((await table.sync()).operation).toBe('full-sync');
    expect(await table.get('granted')).not.toBeNull();
  });
});
