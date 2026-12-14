/** MYK9-3018: the judge assignments pass asks for, counts and keeps the same attended shows. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@/types/auth-types';

vi.mock('@/config/features', () => ({ features: { replicationAttendedShowsOnly: true } }));
vi.mock('../ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: { getAllOrThrow: async () => [{ showId: 'show-a' }] },
}));

const engine = vi.hoisted(() => ({ adapters: [] as Array<Record<string, unknown>> }));
vi.mock('@myk9/replication', async importOriginal => {
  const actual = await importOriginal<typeof import('@myk9/replication')>();
  return {
    ...actual,
    syncReplicatedTable: vi.fn(async (_t: unknown, adapter: Record<string, unknown>) => {
      engine.adapters.push(adapter);
      return { tableName: 'judge_assignments', success: true, operation: 'full-sync' };
    }),
  };
});

const db = vi.hoisted(() => ({ filters: [] as string[] }));
vi.mock('@/services/database/supabaseClient', () => {
  const query = {
    select: () => query,
    in: (column: string, values: string[]) => {
      db.filters.push(`in ${column} ${values.join(',')}`);
      return query;
    },
    eq: (column: string, value: string) => {
      db.filters.push(`eq ${column} ${value}`);
      return query;
    },
    gt: () => query,
    or: () => query,
    order: () => query,
    abortSignal: () => query,
    range: async () => ({ data: [], error: null }),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ count: 0, error: null }).then(resolve),
  };
  return { supabase: { from: () => query } };
});
vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { ReplicatedJudgeAssignmentsTable } from '../ReplicatedJudgeAssignmentsTable';
import { resetAttendedShowsForTests, setSyncAccount } from '../attendedShowsFilter';

type Adapter = {
  getRemoteRowCount: (ctx: object) => Promise<number | undefined>;
  fetchRemoteRows: (ctx: object) => Promise<unknown[]>;
  filterLocalRows: (rows: Array<{ showId: string | null }>) => unknown[];
};

describe('ReplicatedJudgeAssignmentsTable attended shows (MYK9-3018)', () => {
  beforeEach(() => {
    engine.adapters.length = 0;
    db.filters = [];
    resetAttendedShowsForTests();
    localStorage.clear();
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR] });
  });

  it('filters the fetch, the count and the local rows to the attended shows', async () => {
    await new ReplicatedJudgeAssignmentsTable().sync();
    const adapter = engine.adapters[0] as unknown as Adapter;
    await adapter.getRemoteRowCount({});
    await adapter.fetchRemoteRows({ since: 0 });

    expect(db.filters.filter(f => f === 'in show_id show-a')).toHaveLength(2);
    const rows = [{ showId: 'show-a' }, { showId: 'show-b' }, { showId: null }];
    expect(adapter.filterLocalRows(rows)).toEqual([{ showId: 'show-a' }]);
  });

  it('reads one show for a scoped pass, and everything for staff', async () => {
    await new ReplicatedJudgeAssignmentsTable().sync('show-b');
    const scoped = engine.adapters[0] as unknown as Adapter;
    await scoped.fetchRemoteRows({ since: 0 });
    expect(db.filters).toContain('eq show_id show-b');
    expect(scoped.filterLocalRows([{ showId: 'show-a' }, { showId: 'show-b' }])).toEqual([
      { showId: 'show-b' },
    ]);

    setSyncAccount({ authUserId: 'u1', roles: [UserRole.JUDGE] });
    db.filters = [];
    await new ReplicatedJudgeAssignmentsTable().sync();
    const staff = engine.adapters[1] as unknown as Adapter;
    await staff.fetchRemoteRows({ since: 0 });
    expect(db.filters).toEqual([]);
    expect(staff.filterLocalRows([{ showId: 'show-b' }])).toHaveLength(1);
  });
});
