/**
 * MYK9-3018: an exhibitor-only device keeps armbands for the shows it attends (fetch, server count
 * and local scope together); staff and unresolved accounts keep every show; opening a show loads
 * it. Real sync engine over a fake Supabase.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@/types/auth-types';
import { ReplicatedArmbandsTable } from '../ReplicatedArmbandsTable';
import {
  getAttendedShowsFilter,
  rememberOpenedShow,
  resetAttendedShowsForTests,
  setSyncAccount,
} from '../attendedShowsFilter';

const flags = vi.hoisted(() => ({ replicationAttendedShowsOnly: true }));
vi.mock('@/config/features', () => ({ features: flags }));

const entries = vi.hoisted(() => ({ showIds: [] as string[] }));
vi.mock('../ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    getAllOrThrow: async () => entries.showIds.map(showId => ({ showId })),
  },
}));

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({ armbands: [] as Row[], calls: [] as string[] }));

vi.mock('@/services/database/supabaseClient', () => {
  function query(head: boolean) {
    const preds: Array<(row: Row) => boolean> = [];
    let scope = '';
    const builder = {
      gt: () => builder,
      range: () => builder,
      order: () => builder,
      or: () => builder,
      abortSignal: () => builder,
      eq: (column: string, value: unknown) => {
        if (column === 'show_id') scope = `show:${String(value)}`;
        preds.push(row => row[column] === value);
        return builder;
      },
      in: (column: string, values: string[]) => {
        scope = `in:${values.join('|')}`;
        preds.push(row => values.includes(String(row[column])));
        return builder;
      },
      then: (resolve: (value: unknown) => unknown) => {
        const rows = server.armbands.filter(row => preds.every(keep => keep(row)));
        server.calls.push(`${head ? 'count' : 'rows'}${scope ? ` ${scope}` : ''}`);
        return Promise.resolve(
          head ? { count: rows.length, error: null } : { data: rows, error: null }
        ).then(resolve);
      },
    };
    return builder;
  }
  return {
    supabase: {
      from: () => ({
        select: (_columns: string, options?: { head?: boolean }) => query(options?.head === true),
      }),
    },
  };
});

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const armband = (id: string, showId: string): Row => ({
  version: 1,
  id,
  show_id: showId,
  dog_id: `dog-${id}`,
  armband_number: id,
  is_available: false,
  updated_at: '2026-09-25T00:00:00Z',
});

describe('armbands sync keeps only the shows an exhibitor attends (MYK9-3018)', () => {
  let table: ReplicatedArmbandsTable;

  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    localStorage.clear();
    flags.replicationAttendedShowsOnly = true;
    entries.showIds = ['show-a'];
    server.calls = [];
    server.armbands = [armband('a1', 'show-a'), armband('b1', 'show-b')];
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR] });
    table = new ReplicatedArmbandsTable();
  });

  afterEach(async () => {
    resetAttendedShowsForTests();
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it('downloads only the entered show, and counts the server rows with the same filter', async () => {
    const result = await table.sync('', { forceFullSync: true });

    expect(result.success).toBe(true);
    expect(await table.get('a1')).toMatchObject({ id: 'a1' });
    expect(await table.get('b1')).toBeNull();
    expect(server.calls).toContain('rows in:show-a');
    expect(server.calls).toContain('count in:show-a');
  });

  it('keeps every show for a staff account', async () => {
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR, UserRole.SECRETARY] });

    await table.sync('', { forceFullSync: true });

    expect(await table.get('b1')).toMatchObject({ id: 'b1' });
  });

  it('keeps every show while roles are not known yet, and with the flag off', async () => {
    setSyncAccount({ authUserId: 'u1', roles: [] });
    expect(await getAttendedShowsFilter(undefined)).toBeNull();
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR] });
    flags.replicationAttendedShowsOnly = false;
    expect(await getAttendedShowsFilter(undefined)).toBeNull();
  });

  it('loads one show when it is opened (a scoped pass), and keeps it on the next unscoped pass', async () => {
    await table.sync('', { forceFullSync: true });

    const opened = await table.sync('show-b');
    expect(opened.success).toBe(true);
    expect(server.calls).toContain('rows show:show-b');
    expect(await table.get('b1')).toMatchObject({ id: 'b1' });

    rememberOpenedShow('show-b');
    const next = await table.sync('');
    expect(next.success).toBe(true);
    expect(await table.get('b1')).toMatchObject({ id: 'b1' });
  });

  it('backfills with one full sync when a show is entered later', async () => {
    await table.sync('', { forceFullSync: true });
    server.armbands.push({ ...armband('c1', 'show-c'), updated_at: '2026-01-01T00:00:00Z' });
    entries.showIds = ['show-a', 'show-c'];

    await table.sync('');

    expect(await table.get('c1')).toMatchObject({ id: 'c1' });
  });

  it('goes back to every show when the account turns out to be staff', async () => {
    await table.sync('', { forceFullSync: true });
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.JUDGE] });

    await table.sync('');

    expect(await table.get('b1')).toMatchObject({ id: 'b1' });
  });
});
