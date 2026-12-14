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

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({
  armbands: [] as Row[],
  calls: [] as string[],
  /** Count requests answer nothing, so only the scope change can force a full sync. */
  noCount: false,
}));

vi.mock('@/services/database/supabaseClient', () => {
  function query(head: boolean) {
    const preds: Array<(row: Row) => boolean> = [];
    let scope = '';
    let full = false;
    const builder = {
      gt: (column: string, value: unknown) => {
        preds.push(row => String(row[column]) > String(value));
        return builder;
      },
      range: () => builder,
      order: () => builder,
      or: () => builder,
      abortSignal: () => builder,
      eq: (column: string, value: unknown) => {
        if (column === 'show_id') scope = `show:${String(value)}`;
        if (column === 'is_available') full = true;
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
        server.calls.push(
          `${head ? 'count' : full ? 'rows full' : 'rows'}${scope ? ` ${scope}` : ''}`
        );
        return Promise.resolve(
          head
            ? { count: server.noCount ? null : rows.length, error: null }
            : { data: rows, error: null }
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
    server.calls = [];
    server.noCount = false;
    server.armbands = [
      armband('a1', 'aaaaaaaa-0000-4000-8000-00000000000a'),
      armband('b1', 'bbbbbbbb-0000-4000-8000-00000000000b'),
    ];
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR] });
    rememberOpenedShow('aaaaaaaa-0000-4000-8000-00000000000a');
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
    expect(server.calls).toContain('rows full in:aaaaaaaa-0000-4000-8000-00000000000a');
    expect(server.calls).toContain('count in:aaaaaaaa-0000-4000-8000-00000000000a');
  });

  it('keeps every show for a staff account', async () => {
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR, UserRole.SECRETARY] });

    await table.sync('', { forceFullSync: true });

    expect(await table.get('b1')).toMatchObject({ id: 'b1' });
  });

  it('keeps every show while roles are not known yet, and with the flag off', async () => {
    setSyncAccount({ authUserId: 'u1', roles: [] });
    expect(await getAttendedShowsFilter()).toBeNull();
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR] });
    flags.replicationAttendedShowsOnly = false;
    expect(await getAttendedShowsFilter()).toBeNull();
  });

  it('picks up a show opened later with one full sync', async () => {
    await table.sync('', { forceFullSync: true });
    expect(await table.get('b1')).toBeNull();

    server.noCount = true;
    server.calls = [];
    rememberOpenedShow('bbbbbbbb-0000-4000-8000-00000000000b');
    const next = await table.sync();

    expect(server.calls).toContain(
      'rows full in:aaaaaaaa-0000-4000-8000-00000000000a|bbbbbbbb-0000-4000-8000-00000000000b'
    );

    expect(next.success).toBe(true);
    expect(await table.get('b1')).toMatchObject({ id: 'b1' });
  });

  it('backfills with one full sync when a show is entered later', async () => {
    await table.sync('', { forceFullSync: true });
    server.armbands.push({
      ...armband('c1', 'cccccccc-0000-4000-8000-00000000000c'),
      updated_at: '2026-01-01T00:00:00Z',
    });
    rememberOpenedShow('cccccccc-0000-4000-8000-00000000000c');
    server.noCount = true;
    server.calls = [];

    await table.sync('');

    expect(server.calls).toContain(
      'rows full in:aaaaaaaa-0000-4000-8000-00000000000a|cccccccc-0000-4000-8000-00000000000c'
    );

    expect(await table.get('c1')).toMatchObject({ id: 'c1' });
  });

  it('goes back to every show when the account turns out to be staff', async () => {
    await table.sync('', { forceFullSync: true });
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.JUDGE] });

    await table.sync('');

    expect(await table.get('b1')).toMatchObject({ id: 'b1' });
  });
});
