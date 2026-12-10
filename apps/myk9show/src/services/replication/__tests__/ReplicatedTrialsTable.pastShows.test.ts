/**
 * MYK9-2913: an unscoped trials pass leaves completed shows out (fetch, count and local scope
 * together); a scoped pass loads one. Real sync engine over a fake Supabase.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedTrialsTable, type ReplicatedTrial } from '../ReplicatedTrialsTable';
import { resetPastShowsFilterCache } from '../pastShowsFilter';

const flags = vi.hoisted(() => ({ replicationSkipPastShows: false }));
vi.mock('@/config/features', () => ({ features: flags }));

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({
  shows: [] as Row[],
  trials: [] as Row[],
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
        const source = table === 'shows' ? server.shows : server.trials;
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

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const serverTrial = (id: string, showId: string): Row => ({
  id,
  show_id: showId,
  name: id,
  date: '2026-10-10',
  updated_at: '2026-09-25T00:00:00Z',
});
const localTrial = (id: string, showId: string): ReplicatedTrial =>
  ({ id, showId, name: id, date: '2026-10-10' }) as ReplicatedTrial;

describe('ReplicatedTrialsTable skips completed shows (MYK9-2913)', () => {
  let table: ReplicatedTrialsTable;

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
    server.trials = [serverTrial('t-past', 'past'), serverTrial('t-live', 'live')];
    table = new ReplicatedTrialsTable();
  });

  afterEach(async () => {
    flags.replicationSkipPastShows = false;
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it('downloads only the live show on an unscoped first sync', async () => {
    const result = await table.sync('', { forceFullSync: true });

    expect(result.success).toBe(true);
    expect(await table.get('t-live')).toMatchObject({ id: 't-live' });
    expect(await table.get('t-past')).toBeNull();
  });

  it('counts the server rows with the same exclusion, so a first sync is not a partial replica', async () => {
    await table.sync('', { forceFullSync: true });

    expect(server.calls).toContain('trials:count:1');
  });

  it('keeps a completed show opened earlier, and does not force a full sync because of it', async () => {
    await table.sync('', { forceFullSync: true });
    // Opening the show runs a scoped pass, which is never filtered.
    await table.sync('past');
    expect(await table.get('t-past')).toMatchObject({ id: 't-past' });

    const again = await table.sync('', { forceFullSync: true });

    expect(again.success).toBe(true);
    expect(await table.get('t-past')).toMatchObject({ id: 't-past' });
    expect(await table.get('t-live')).toMatchObject({ id: 't-live' });
    const next = await table.sync('');
    expect(next.operation).toBe('incremental-sync');
  });

  it('downloads everything when the flag is off', async () => {
    flags.replicationSkipPastShows = false;
    resetPastShowsFilterCache();

    await table.sync('', { forceFullSync: true });

    expect(await table.get('t-past')).toMatchObject({ id: 't-past' });
  });

  it('downloads everything when the completed-show lookup fails', async () => {
    server.failShowLookup = true;

    const result = await table.sync('', { forceFullSync: true });

    expect(result.success).toBe(true);
    expect(await table.get('t-past')).toMatchObject({ id: 't-past' });
  });

  it('leaves a local trial of a completed show alone', async () => {
    await table.set('t-local', localTrial('t-local', 'past'));

    await table.sync('', { forceFullSync: true });

    expect(await table.get('t-local')).toMatchObject({ id: 't-local' });
  });

  it('backfills a reopened show on the next unscoped pass, though its trials carry old timestamps', async () => {
    await table.sync('', { forceFullSync: true });
    expect(await table.get('t-past')).toBeNull();

    server.shows = [
      { id: 'past', status: 'published' },
      { id: 'live', status: 'published' },
    ];
    resetPastShowsFilterCache();
    const result = await table.sync('');

    expect(result.operation).toBe('full-sync');
    expect(await table.get('t-past')).toMatchObject({ id: 't-past' });
    expect((await table.sync('')).operation).toBe('incremental-sync');
  });
});
