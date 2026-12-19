/**
 * MYK9-2252: the shared keyset pager reads every row, not the first `max_rows`.
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fetchKeysetPages } from '../keysetPager';
import { observeFollowedPage, pageEndsRead, resetObservedServerLimit } from '../pagerServerLimit';
import { createFakePostgrestTable } from '@/test/utils/fakePostgrestTable';

const T0 = Date.parse('2026-01-01T00:00:00.000Z');

const makeRows = (count: number, updatedAt: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => ({
    id: `id-${String(index).padStart(5, '0')}`,
    updated_at: updatedAt(index),
  }));

beforeEach(() => {
  resetObservedServerLimit();
});

const readAll = (table: ReturnType<typeof createFakePostgrestTable>, since = 0) =>
  fetchKeysetPages({ base: () => table.from(), since });

describe('fetchKeysetPages', () => {
  it('returns all 2,500 rows when the server caps one response at 1,000', async () => {
    const rows = makeRows(2500, i => new Date(T0 + i * 1000).toISOString());
    const table = createFakePostgrestTable(rows);

    const result = await readAll(table);

    // Two full pages, then a partial one shorter than the limit they showed (MYK9-3019).
    expect(result.map(row => row.id)).toEqual(rows.map(row => row.id));
    expect(table.requests).toHaveLength(3);
  });

  it('skips no row when more than one page shares one updated_at', async () => {
    // Classes cloned in one statement share a timestamp; a cursor on the
    // timestamp alone would drop rows at every page boundary.
    const sameInstant = '2026-03-03T12:00:00.000Z';
    const rows = makeRows(2300, () => sameInstant);
    const table = createFakePostgrestTable(rows);

    const result = await readAll(table);

    expect(new Set(result.map(row => row.id)).size).toBe(2300);
    expect(result).toHaveLength(2300);
  });

  it('pages on the (updated_at, id) cursor and never on an offset', async () => {
    const rows = makeRows(1200, () => '2026-03-03T12:00:00.000Z');
    const table = createFakePostgrestTable(rows);

    await readAll(table);

    expect(table.requests[0]).toContain('gt updated_at');
    expect(table.requests[1]).toContain('or keyset');
    expect(table.requests.every(request => request.includes('order(updated_at,id)'))).toBe(true);
  });

  it('ends a read on a short first page, with no empty confirming request (MYK9-3234)', async () => {
    const table = createFakePostgrestTable(makeRows(5, i => new Date(T0 + i).toISOString()));

    expect(await readAll(table)).toHaveLength(5);
    expect(table.requests).toHaveLength(1);
  });

  it('reads every row when the server returns fewer rows than the page size (lower hosted max_rows)', async () => {
    // The pager asks for 1,000 but this server caps a response at 500, which an
    // earlier read (an id scan) already showed.
    observeFollowedPage(500, 1000);
    const sameInstant = '2026-03-03T12:00:00.000Z';
    const rows = makeRows(1700, i => (i < 600 ? new Date(T0 + i).toISOString() : sameInstant));
    const table = createFakePostgrestTable(rows, 500);

    const result = await readAll(table);

    expect(new Set(result.map(row => row.id)).size).toBe(1700);
    // 500 + 500 + 500 + 200: the 200 is shorter than the 500 limit the earlier pages showed.
    expect(table.requests).toHaveLength(4);
    expect(table.requests[3]).toMatch(/-> 200$/);
  });

  // MYK9-3019: a short page ends the read only when the server has shown a limit above it.
  it('reads a download smaller than one page in one request once the server limit is known', async () => {
    // A 1,000-row page that had more behind it shows the server's limit.
    pageEndsRead(1000, 1000, 1000);
    const table = createFakePostgrestTable(makeRows(5, i => new Date(T0 + i).toISOString()));

    expect(await readAll(table)).toHaveLength(5);
    expect(table.requests).toHaveLength(1);
  });

  it('ends a short page from the start and lowers the floor when a short page was followed (MYK9-3234)', async () => {
    const table = createFakePostgrestTable(makeRows(2300, i => new Date(T0 + i).toISOString()));
    await readAll(table);
    // 1000 + 1000 + 300: the 300 is below the 1,000 the first pages showed, so no empty request.
    expect(table.requests).toHaveLength(3);

    const small = createFakePostgrestTable(makeRows(40, i => new Date(T0 + i).toISOString()));
    await readAll(small);
    expect(small.requests).toHaveLength(1);

    // A 500-row page that more rows followed: Max rows was lowered, so 500 is the new floor.
    expect(pageEndsRead(500, 300, 1000)).toBe(true);
    expect(pageEndsRead(0, 500, 1000)).toBe(false);
    expect(pageEndsRead(0, 499, 1000)).toBe(true);
  });

  it('does not end a read on a full page of a smaller request after a larger limit was shown', async () => {
    pageEndsRead(1000, 1000, 1000);
    const table = createFakePostgrestTable(makeRows(1100, i => new Date(T0 + i).toISOString()));

    const result = await fetchKeysetPages({ base: () => table.from(), since: 0, pageSize: 500 });

    expect(result).toHaveLength(1100);
  });

  it('never ends early on a page that is not below the limit the server showed', async () => {
    // A server that caps responses at 500 while the pager asks for 1,000, shown by an earlier read.
    observeFollowedPage(500, 1000);
    const table = createFakePostgrestTable(
      makeRows(1700, i => new Date(T0 + i).toISOString()),
      500
    );
    const result = await readAll(table);
    expect(result).toHaveLength(1700);
  });

  it('stops instead of looping when the server ignores the cursor', async () => {
    const rows = makeRows(1000, i => new Date(T0 + i).toISOString());
    const table = createFakePostgrestTable(rows);
    const ignoringCursor = () => {
      const builder = table.from();
      builder.gt = () => builder;
      builder.or = () => builder;
      return builder;
    };

    const result = await fetchKeysetPages({ base: ignoringCursor, since: 0 });

    // The repeated page is dropped, not appended, and the read ends after it.
    expect(result.map(row => row.id)).toEqual(rows.map(row => row.id));
    expect(table.requests).toHaveLength(2);
  });

  it('returns only rows newer than `since`', async () => {
    const rows = makeRows(10, i => new Date(T0 + i * 1000).toISOString());
    const table = createFakePostgrestTable(rows);

    const result = await readAll(table, T0 + 4500);

    expect(result.map(row => row.id)).toEqual(rows.slice(5).map(row => row.id));
  });

  it('applies the scope filter on every page', async () => {
    const rows = makeRows(2200, i => new Date(T0 + i * 1000).toISOString()).map((row, i) => ({
      ...row,
      show_id: i % 2 === 0 ? 'show-a' : 'show-b',
    }));
    const table = createFakePostgrestTable(rows);

    const result = await fetchKeysetPages({
      base: () => table.from(),
      since: 0,
      pageSize: 500,
      scope: query => query.eq('show_id', 'show-a'),
    });

    expect(result).toHaveLength(1100);
    expect(table.requests.every(request => request.includes('eq show_id'))).toBe(true);
  });

  it('stops paging after the current page when the signal aborts', async () => {
    const table = createFakePostgrestTable(makeRows(2500, i => new Date(T0 + i).toISOString()));
    const controller = new AbortController();
    const abortSignal = vi.fn((signal: AbortSignal) => signal);
    let started = 0;

    const read = fetchKeysetPages({
      base: () => {
        started += 1;
        const builder = table.from();
        const withAbort = Object.assign(builder, {
          abortSignal: (signal: AbortSignal) => {
            abortSignal(signal);
            // Cancel while the first page is in flight.
            controller.abort(new Error('sync cancelled'));
            return withAbort;
          },
        });
        return withAbort;
      },
      since: 0,
      signal: controller.signal,
    });

    await expect(read).rejects.toThrow('sync cancelled');
    expect(started).toBe(1);
    expect(table.requests).toHaveLength(1);
    expect(abortSignal).toHaveBeenCalledWith(controller.signal);
  });

  it('throws instead of returning short when a page ends on a row without id or updated_at', async () => {
    const rows = makeRows(1000, i => new Date(T0 + i).toISOString());
    rows[999] = { id: '', updated_at: rows[999]!.updated_at };
    const table = createFakePostgrestTable(rows);

    await expect(readAll(table)).rejects.toThrow(/without id or updated_at/);
  });

  it('throws with the server message and the prefix on an error', async () => {
    const failing = {
      gt: () => failing,
      or: () => failing,
      order: () => failing,
      range: async () => ({ data: null, error: { message: 'boom' } }),
    };

    await expect(
      fetchKeysetPages({ base: () => failing, since: 0, errorPrefix: 'Trials fetch failed' })
    ).rejects.toThrow('Trials fetch failed: boom');
  });
});
