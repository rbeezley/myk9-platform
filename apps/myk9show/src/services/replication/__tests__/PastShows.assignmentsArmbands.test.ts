/**
 * MYK9-2913: unscoped judge assignment and armband passes leave completed shows out (fetch, count
 * and local scope together); a scoped pass loads one. Real sync engine over a fake Supabase.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedJudgeAssignmentsTable } from '../ReplicatedJudgeAssignmentsTable';
import { ReplicatedArmbandsTable } from '../ReplicatedArmbandsTable';
import { resetPastShowsFilterCache } from '../pastShowsFilter';

const flags = vi.hoisted(() => ({ replicationSkipPastShows: false }));
vi.mock('@/config/features', () => ({ features: flags }));

type Row = Record<string, unknown>;
const server = vi.hoisted(() => ({
  shows: [] as Row[],
  trials: [] as Row[],
  judge_assignments: [] as Row[],
  armbands: [] as Row[],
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
              : table === 'judge_assignments'
                ? server.judge_assignments
                : server.armbands;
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

const assignment = (id: string, showId: string): Row => ({
  id,
  show_id: showId,
  person_id: 'p1',
  updated_at: '2026-09-25T00:00:00Z',
});
const armband = (id: string, showId: string): Row => ({
  id,
  show_id: showId,
  armband_number: id,
  is_available: false,
  version: 1,
  updated_at: '2026-09-25T00:00:00Z',
});

describe('judge assignments and armbands skip completed shows (MYK9-2913)', () => {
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
    server.trials = [];
    server.judge_assignments = [assignment('ja-past', 'past'), assignment('ja-live', 'live')];
    server.armbands = [armband('ab-past', 'past'), armband('ab-live', 'live')];
  });

  afterEach(async () => {
    flags.replicationSkipPastShows = false;
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it('judge assignments: unscoped pass leaves the completed show out, a scoped pass loads it and it stays', async () => {
    const table = new ReplicatedJudgeAssignmentsTable();
    await table.sync('');
    expect(await table.get('ja-live')).toMatchObject({ id: 'ja-live' });
    expect(await table.get('ja-past')).toBeNull();
    expect(server.calls).toContain('judge_assignments:count:1');

    await table.sync('past');
    expect(await table.get('ja-past')).toMatchObject({ id: 'ja-past' });

    await table.sync('', { forceFullSync: true });
    expect(await table.get('ja-past')).toMatchObject({ id: 'ja-past' });
  });

  it('judge assignments: a reopened show is backfilled', async () => {
    const table = new ReplicatedJudgeAssignmentsTable();
    await table.sync('');
    server.shows = [
      { id: 'past', status: 'published' },
      { id: 'live', status: 'published' },
    ];
    resetPastShowsFilterCache();

    await table.sync('');

    expect(await table.get('ja-past')).toMatchObject({ id: 'ja-past' });
  });

  it('armbands: unscoped pass leaves the completed show out, a scoped pass loads it and it stays', async () => {
    const table = new ReplicatedArmbandsTable();
    await table.sync('', { forceFullSync: true });
    expect(await table.get('ab-live')).toMatchObject({ id: 'ab-live' });
    expect(await table.get('ab-past')).toBeNull();

    await table.sync('past', { forceFullSync: true });
    expect(await table.get('ab-past')).toMatchObject({ id: 'ab-past' });

    await table.sync('', { forceFullSync: true });
    expect(await table.get('ab-past')).toMatchObject({ id: 'ab-past' });
  });

  it('both download everything with the flag off', async () => {
    flags.replicationSkipPastShows = false;
    resetPastShowsFilterCache();
    const assignments = new ReplicatedJudgeAssignmentsTable();
    const armbands = new ReplicatedArmbandsTable();

    await assignments.sync('');
    await armbands.sync('', { forceFullSync: true });

    expect(await assignments.get('ja-past')).toMatchObject({ id: 'ja-past' });
    expect(await armbands.get('ab-past')).toMatchObject({ id: 'ab-past' });
  });

  it('an unscoped pass keeps the table-global sync metadata the readiness and account guards read', async () => {
    const assignments = new ReplicatedJudgeAssignmentsTable();
    const armbands = new ReplicatedArmbandsTable();

    await assignments.sync('');
    await armbands.sync('', { forceFullSync: true });

    expect((await assignments.getSyncMetadata())?.expectedRemoteRows).toBeDefined();
    expect((await armbands.getSyncMetadata())?.totalRows).toBeDefined();
  });

  it('judge assignments honour an explicit forced full sync', async () => {
    const table = new ReplicatedJudgeAssignmentsTable();
    await table.sync('');
    server.calls = [];

    await table.sync('', { forceFullSync: true });

    // A full pass reads every live row again, not just changes since the watermark.
    expect(server.calls).toContain('judge_assignments:1');
  });
});
