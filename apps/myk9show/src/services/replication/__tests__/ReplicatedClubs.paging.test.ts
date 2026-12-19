/**
 * MYK9-2252: the clubs adapter pages its download, and its visibility reconcile
 * reads every visible id, past PostgREST's max_rows and past a hosted max_rows
 * below the page size.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createFakePostgrestTable } from '@/test/utils/fakePostgrestTable';

const server = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  table: null as unknown as { from: () => unknown; requests: string[] },
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user-test' } } } }),
    },
    from: () => ({
      select: (columns: string, options?: { head?: boolean }) => {
        if (!options?.head) return (server.table.from() as { select: () => unknown }).select();
        const answer = { count: server.rows.length, error: null };
        const head: Record<string, unknown> = {
          is: () => head,
          abortSignal: () => head,
          then: (resolve: (value: unknown) => unknown) => resolve(answer),
        };
        void columns;
        return head;
      },
    }),
  },
}));

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { ReplicatedClubsTable } from '../ReplicatedClubsTable';
import { resetIdScanCadence } from '../idScanCadence';
import { observeFollowedPage, pageEndsRead, resetObservedServerLimit } from '../pagerServerLimit';

const T0 = Date.parse('2026-01-01T00:00:00.000Z');
const pad = (index: number) => String(index).padStart(5, '0');

function serve(count: number, maxRows: number) {
  const sameInstant = '2026-05-05T10:00:00.000Z';
  server.rows = Array.from({ length: count }, (_, i) => ({
    id: `club-${pad(i)}`,
    name: `Club ${i}`,
    club_type: 'kennel_club',
    status: 'active',
    deleted_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    // Rows from 400 on share one timestamp, straddling the page boundaries.
    updated_at: i < 400 ? new Date(T0 + i * 1000).toISOString() : sameInstant,
  }));
  server.table = createFakePostgrestTable(server.rows, maxRows);
  // MYK9-3234: reads stop on a short page while the 1,000-row floor stands; an id scan
  // that met the cap is what lowers it, so these cases start after one did.
  if (maxRows < 1000) observeFollowedPage(maxRows, 1000);
}

describe('ReplicatedClubsTable paging (MYK9-2252)', () => {
  beforeEach(async () => {
    resetIdScanCadence();
    resetObservedServerLimit();
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  afterEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it('syncs more than 1,000 clubs, including rows that share one updated_at', async () => {
    serve(2300, 1000);
    const table = new ReplicatedClubsTable();

    const result = await table.sync();

    expect(result.success).toBe(true);
    const stored = await table.getAll();
    expect(stored).toHaveLength(2300);
    expect(new Set(stored.map(row => row.id)).size).toBe(2300);
  });

  it('syncs every club when the server caps a response below the page size', async () => {
    serve(1300, 500);
    const table = new ReplicatedClubsTable();

    const result = await table.sync();

    expect(result.success).toBe(true);
    expect(await table.getAll()).toHaveLength(1300);
  });

  it('prunes a club the server no longer shows, even when the visible set is past one page', async () => {
    serve(1300, 500);
    const table = new ReplicatedClubsTable();
    await table.sync();
    server.rows.splice(1250, 1);
    server.table = createFakePostgrestTable(server.rows, 500);

    const removed = await table.reconcileVisibility();

    expect(removed).toBe(1);
    expect(await table.getAll()).toHaveLength(1299);
  });

  it('prunes nothing when the server ignores the id cursor and the ids read fall short of the count', async () => {
    serve(1300, 500);
    const table = new ReplicatedClubsTable();
    await table.sync();
    server.rows.splice(1250, 1);
    const real = createFakePostgrestTable(server.rows, 500);
    server.table = {
      requests: real.requests,
      from: () => {
        const builder = real.from();
        builder.gt = () => builder;
        return builder;
      },
    };

    const removed = await table.reconcileVisibility();

    // One page, then the same page again: the read stops at 500 of 1,299 and prunes nothing.
    expect(removed).toBe(0);
    expect(await table.getAll()).toHaveLength(1300);
    expect(real.requests).toHaveLength(2);
  });

  it('lowers the pager floor when the visibility id scan meets a capped page (MYK9-3234)', async () => {
    serve(1300, 1000);
    const table = new ReplicatedClubsTable();
    await table.sync();
    server.table = createFakePostgrestTable(server.rows, 500);

    await table.reconcileVisibility();

    // 500 rows were followed by more, so 500 is the limit now: a 700-row page is not the last.
    expect(pageEndsRead(0, 500, 1000)).toBe(false);
    expect(pageEndsRead(0, 499, 1000)).toBe(true);
  });
});
