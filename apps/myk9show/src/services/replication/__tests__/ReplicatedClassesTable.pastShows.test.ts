/**
 * MYK9-2913: an unscoped classes pass leaves the classes of completed shows out (fetch, count and local scope
 * together); a scoped pass loads one. Real sync engine over a fake Supabase.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedClassesTable } from '../ReplicatedClassesTable';
import { markHideCountsOwed } from '../hideCountsOwed';
import { resetPastShowsFilterCache } from '../pastShowsFilter';

const flags = vi.hoisted(() => ({ replicationSkipPastShows: false }));
vi.mock('@/config/features', () => ({ features: flags }));

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({
  shows: [] as Row[],
  trials: [] as Row[],
  classes: [] as Row[],
  failShowLookup: false,
  calls: [] as string[],
}));

vi.mock('@/services/database/supabaseClient', () => {
  function query(table: string, head: boolean) {
    const preds: Array<(row: Row) => boolean> = [];
    const builder = {
      gt: () => builder,
      range: () => builder,
      limit: () => builder,
      order: () => builder,
      is: () => builder,
      or: (expression: string) => {
        const [, after, , id] =
          /updated_at\.gt\.(.+?),and\(updated_at\.eq\.(.+?),id\.gt\.(.+)\)$/.exec(expression)!;
        preds.push(
          row =>
            String(row.updated_at) > after! || (row.updated_at === after && String(row.id) > id!)
        );
        return builder;
      },
      eq: (column: string, value: unknown) => {
        preds.push(row => row[column] === value);
        return builder;
      },
      in: (column: string, values: string[]) => {
        preds.push(row => values.includes(String(row[column])));
        return builder;
      },
      not: (column: string, op: string, value: string) => {
        expect(op).toBe('in');
        const ids = value.slice(1, -1).split(',');
        preds.push(row => !ids.includes(String(row[column])));
        return builder;
      },
      then: (resolve: (value: unknown) => unknown) => {
        if (table === 'shows' && server.failShowLookup) {
          return Promise.resolve({ data: null, error: { message: 'boom' } }).then(resolve);
        }
        const source =
          table === 'shows'
            ? server.shows
            : table === 'trials'
              ? server.trials
              : table === 'classes'
                ? server.classes
                : [];
        const rows = source.filter(row => preds.every(keep => keep(row)));
        server.calls.push(`${table}${head ? ':count' : ''}:${rows.length}`);
        return Promise.resolve(
          head ? { count: rows.length, error: null } : { data: rows, error: null }
        ).then(resolve);
      },
    };
    return builder;
  }
  return {
    supabase: {
      from: (table: string) => ({
        select: (_columns: string, options?: { head?: boolean }) =>
          query(table, options?.head === true),
      }),
    },
  };
});

vi.mock('../resolveClassHideCounts', () => ({
  resolveHideCountsForClassRows: vi.fn(async () => new Map()),
}));

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const serverClass = (id: string, trialId: string): Row => ({
  id,
  trial_id: trialId,
  name: id,
  updated_at: '2026-09-25T00:00:00Z',
});

describe('ReplicatedClassesTable skips the classes of completed shows (MYK9-2913)', () => {
  let table: ReplicatedClassesTable;

  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    localStorage.clear();
    resetPastShowsFilterCache();
    flags.replicationSkipPastShows = true;
    server.failShowLookup = false;
    server.calls = [];
    server.shows = [
      { id: 'past', status: 'completed' },
      { id: 'live', status: 'published' },
    ];
    server.trials = [
      { id: 'tr-past', show_id: 'past' },
      { id: 'tr-live', show_id: 'live' },
    ];
    server.classes = [serverClass('c-past', 'tr-past'), serverClass('c-live', 'tr-live')];
    table = new ReplicatedClassesTable();
  });

  afterEach(async () => {
    flags.replicationSkipPastShows = false;
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it('downloads only the live show classes on an unscoped first sync, counted the same way', async () => {
    const result = await table.sync('', { forceFullSync: true });

    expect(result.success).toBe(true);
    expect(await table.get('c-live')).toMatchObject({ id: 'c-live' });
    expect(await table.get('c-past')).toBeNull();
    expect(server.calls).toContain('classes:count:1');
  });

  it('loads a completed show trial on a scoped pass, and keeps it through the next full sync', async () => {
    await table.sync('', { forceFullSync: true });
    await table.sync('tr-past');
    expect(await table.get('c-past')).toMatchObject({ id: 'c-past' });

    await table.sync('', { forceFullSync: true });

    expect(await table.get('c-past')).toMatchObject({ id: 'c-past' });
    expect((await table.sync('')).operation).toBe('incremental-sync');
  });

  it('downloads everything when the flag is off', async () => {
    flags.replicationSkipPastShows = false;
    resetPastShowsFilterCache();

    await table.sync('', { forceFullSync: true });

    expect(await table.get('c-past')).toMatchObject({ id: 'c-past' });
  });

  it('backfills a reopened show on the next unscoped pass, though its classes carry old timestamps', async () => {
    await table.sync('', { forceFullSync: true });
    expect(await table.get('c-past')).toBeNull();

    server.shows = [
      { id: 'past', status: 'published' },
      { id: 'live', status: 'published' },
    ];
    resetPastShowsFilterCache();
    const result = await table.sync('');

    expect(result.operation).toBe('full-sync');
    expect(await table.get('c-past')).toMatchObject({ id: 'c-past' });
  });

  it('does not fetch an owed hide-count class of a completed show on an unscoped pass', async () => {
    markHideCountsOwed([{ id: 'c-past', trial_id: 'tr-past' }]);

    await table.sync('', { forceFullSync: true });

    expect(await table.get('c-past')).toBeNull();
    // A scoped pass for that trial still carries the owed class.
    await table.sync('tr-past');
    expect(await table.get('c-past')).toMatchObject({ id: 'c-past' });
  });
});
