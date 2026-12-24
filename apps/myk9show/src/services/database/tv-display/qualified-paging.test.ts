// MYK9-3473: the server returns at most 1,000 rows per request, so a weekend
// with more qualified runs than that has to be read in pages.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createChainableQuery,
  mockPublicSupabase,
  mockSupabase,
  resetMockSupabase,
} from '@/test/mocks/supabase';

import { getTVDisplayResults } from '.';

type Row = {
  class_id: string;
  search_time_seconds: number;
  entry_status: string;
  check_in_status: string;
};

const classRows = [{ id: 'class-done', name: 'Advanced B', trials: { show_id: 'show-1' } }];

// The first 500 were withdrawn after scoring, so reading any row twice or
// missing one changes the tally, not just which rows arrived.
const rows: Row[] = Array.from({ length: 2001 }, (_, i) => ({
  class_id: 'class-done',
  search_time_seconds: i === 1500 ? 12.3 : 40,
  entry_status: i < 500 ? 'withdrawn' : 'confirmed',
  check_in_status: 'checked_in',
}));

/**
 * A server that honours order and range, caps a page at 1,000 rows, and hands
 * rows back in a different natural order on every request.
 */
function qualifiedQuery(failFrom?: number) {
  let reads = 0;
  let selected: string[] = [];
  return () => {
    const order: Array<keyof Row> = [];
    const query = {
      select: (columns: string) => {
        selected = columns.split(', ');
        return query;
      },
      in: () => query,
      eq: () => query,
      order: (column: keyof Row) => {
        order.push(column);
        return query;
      },
      range: async (from: number, to: number) => {
        reads += 1;
        // Offset pages are only exact when rows that tie are identical, so the
        // order has to name every column the read selects.
        expect([...order].sort()).toEqual([...selected].sort());
        if (failFrom !== undefined && from >= failFrom) {
          return { data: null, error: { message: 'page two failed' } };
        }
        const shift = (reads * 137) % rows.length;
        const served = [...rows.slice(shift), ...rows.slice(0, shift)].sort((a, b) => {
          for (const column of order) {
            if (a[column] < b[column]) return -1;
            if (a[column] > b[column]) return 1;
          }
          return 0;
        });
        return { data: served.slice(from, Math.min(to + 1, from + 1000)), error: null };
      },
    };
    return query;
  };
}

function mockResults(failFrom?: number) {
  mockSupabase.rpc.mockResolvedValue({ data: [], error: null });
  mockSupabase.from.mockImplementation(() =>
    createChainableQuery({ data: classRows, error: null })
  );
  const qualified = qualifiedQuery(failFrom);
  let publicReads = 0;
  // The first public read is the placements; every one after it is a qualified page.
  mockPublicSupabase.from.mockImplementation(() => {
    publicReads += 1;
    return publicReads === 1 ? createChainableQuery({ data: [], error: null }) : qualified();
  });
}

describe('TV results with more than 1,000 qualified runs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockSupabase();
  });

  it('counts every qualified run and finds the fastest, all read as anon', async () => {
    mockResults();

    const result = await getTVDisplayResults('show-1');

    expect(result[0].qualifiedCount).toBe(1501);
    expect(result[0].fastestTime).toBe(12.3);
    expect(mockSupabase.from.mock.calls.map(([table]) => table)).toEqual(['classes']);
  });

  it('fails the refresh when a later page fails, never showing a partial count', async () => {
    mockResults(1000);

    await expect(getTVDisplayResults('show-1')).rejects.toThrow(
      'Unable to refresh TV qualified: page two failed'
    );
  });
});
