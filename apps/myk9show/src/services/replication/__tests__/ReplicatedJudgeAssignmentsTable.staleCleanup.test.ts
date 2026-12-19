import { beforeEach, describe, expect, it, vi } from 'vitest';

const engine = vi.hoisted(() => ({ calls: [] as unknown[] }));

vi.mock('@myk9/replication', async importOriginal => {
  const actual = await importOriginal<typeof import('@myk9/replication')>();
  return {
    ...actual,
    syncReplicatedTable: vi.fn(async (_table: unknown, adapter: unknown) => {
      engine.calls.push(adapter);
      return { tableName: 'judge_assignments', success: true, operation: 'full-sync' };
    }),
  };
});

const db = vi.hoisted(() => ({
  pages: [] as unknown[][],
  cursors: [] as string[],
  signals: [] as AbortSignal[],
  afterRange: undefined as (() => void) | undefined,
}));

vi.mock('@/services/database/supabaseClient', () => {
  const query = {
    select: () => query,
    gt: () => {
      db.cursors.push('first');
      return query;
    },
    or: (filter: string) => {
      db.cursors.push(filter);
      return query;
    },
    order: () => query,
    abortSignal: (signal: AbortSignal) => {
      db.signals.push(signal);
      return query;
    },
    range: async () => {
      const data = db.pages.shift() ?? [];
      db.afterRange?.();
      return { data, error: null };
    },
  };
  return { supabase: { from: () => query } };
});

import {
  JUDGE_ASSIGNMENTS_PAGE_SIZE,
  ReplicatedJudgeAssignmentsTable,
} from '../ReplicatedJudgeAssignmentsTable';
import { observeFollowedPage, resetObservedServerLimit } from '../pagerServerLimit';

// Module-scope state shared by both describes: reset it before every test, or
// a shuffled order leaks one test's captured sync calls and pages into another.
beforeEach(() => {
  resetObservedServerLimit();
  engine.calls.length = 0;
  db.pages = [];
  db.cursors = [];
  db.signals = [];
  db.afterRange = undefined;
});

// MYK9-775: judge assignments are hard-deleted, so without this opt-in a judge
// removed on the server stayed on every other device's replica forever.
describe('ReplicatedJudgeAssignmentsTable sync', () => {
  it('opts into stale-row cleanup after a full fetch', async () => {
    await new ReplicatedJudgeAssignmentsTable().sync();
    expect(engine.calls).toHaveLength(1);
    expect(engine.calls[0]).toMatchObject({ cleanupStaleRowsOnFullSync: true });
  });
});

// MYK9-776: PostgREST caps a response at max_rows. The cleanup only runs after
// a fetch that returned the whole server count, so the fetch must page.
describe('ReplicatedJudgeAssignmentsTable fetch', () => {
  it('pages by (updated_at, id) until a page shorter than the limit already shown (MYK9-3019)', async () => {
    const row = (i: number) => ({ id: `ja-${i}`, updated_at: '2026-09-25T00:00:00Z' });
    db.pages = [
      Array.from({ length: JUDGE_ASSIGNMENTS_PAGE_SIZE }, (_, i) => row(i)),
      [row(JUDGE_ASSIGNMENTS_PAGE_SIZE)],
    ];
    await new ReplicatedJudgeAssignmentsTable().sync();
    const adapter = engine.calls[0] as {
      fetchRemoteRows: (args: { since: number }) => Promise<unknown[]>;
    };

    const rows = await adapter.fetchRemoteRows({ since: 0 });

    expect(rows).toHaveLength(JUDGE_ASSIGNMENTS_PAGE_SIZE + 1);
    expect(db.cursors).toEqual([
      'first',
      `updated_at.gt.2026-09-25T00:00:00Z,and(updated_at.eq.2026-09-25T00:00:00Z,id.gt.ja-${JUDGE_ASSIGNMENTS_PAGE_SIZE - 1})`,
    ]);
  });

  // MYK9-2420: a cancelled sync must release the in-flight request.
  type SignalFetch = (args: { since: number; signal: AbortSignal }) => Promise<unknown[]>;
  const row = (i: number) => ({ id: `ja-${i}`, updated_at: '2026-09-25T00:00:00Z' });

  it('hands the sync signal to every page request, including the terminal empty page', async () => {
    // MYK9-3234: a short page ends a read while the 1,000-row floor stands; these cases
    // page one row at a time, so show the pager a server that caps responses at one row.
    observeFollowedPage(1, 1000);
    db.pages = [[row(1)], [row(2)]];
    await new ReplicatedJudgeAssignmentsTable().sync();
    const adapter = engine.calls[0] as { fetchRemoteRows: SignalFetch };
    const controller = new AbortController();

    await adapter.fetchRemoteRows({ since: 0, signal: controller.signal });

    // Two pages, then the empty page that ends the read.
    expect(db.signals).toHaveLength(3);
    expect(db.signals.every(signal => signal === controller.signal)).toBe(true);
  });

  it('never requests page two once the signal aborts after page one', async () => {
    // MYK9-3234: a short page ends a read while the 1,000-row floor stands; these cases
    // page one row at a time, so show the pager a server that caps responses at one row.
    observeFollowedPage(1, 1000);
    db.pages = [[row(1)], [row(2)]];
    await new ReplicatedJudgeAssignmentsTable().sync();
    const adapter = engine.calls[0] as { fetchRemoteRows: SignalFetch };
    const controller = new AbortController();
    db.afterRange = () => controller.abort();

    await expect(
      adapter.fetchRemoteRows({ since: 0, signal: controller.signal })
    ).rejects.toThrow();

    expect(db.signals).toHaveLength(1);
    expect(db.cursors).toEqual(['first']);
  });
});
