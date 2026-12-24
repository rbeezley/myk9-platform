import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useShowStats } from './useShowStats';
import { useShowStatsAvailability } from './useShowStatsAvailability';

interface FakeRow {
  id: string;
  show_id: string;
  is_scored: boolean;
  result_text: string | null;
}

const db = vi.hoisted(() => ({ rows: [] as unknown[], viewReads: 0 }));

/** A view that applies the filters and, like PostgREST, never returns more than 1,000 rows. */
vi.mock('@/services/database/supabaseClient', () => {
  const MAX_ROWS = 1000;
  function query(table: string) {
    let rows = table === 'view_authenticated_entry_results' ? [...(db.rows as FakeRow[])] : [];
    let limit = MAX_ROWS;
    let scoped = false;
    const builder = {
      select: () => builder,
      in: () => builder,
      eq: (column: string, value: unknown) => {
        if (column === 'is_scored') rows = rows.filter(r => r.is_scored === value);
        if (column === 'show_id') {
          scoped = true;
          rows = rows.filter(r => r.show_id === value);
        }
        return builder;
      },
      not: (column: 'result_text') => {
        rows = rows.filter(r => r[column] !== null);
        return builder;
      },
      gt: (_column: string, value: string) => {
        rows = rows.filter(r => r.id > value);
        return builder;
      },
      order: () => {
        rows.sort((a, b) => a.id.localeCompare(b.id));
        return builder;
      },
      limit: (count: number) => {
        limit = Math.min(count, MAX_ROWS);
        return builder;
      },
      range: (from: number, to: number) => {
        limit = Math.min(to - from + 1, MAX_ROWS);
        return builder;
      },
      then: (resolve: (value: unknown) => unknown) => {
        const isView = table === 'view_authenticated_entry_results';
        if (isView) db.viewReads += 1;
        // Every read of the view must name its show, or it reads other shows too.
        const error = isView && !scoped ? new Error('unscoped view read') : null;
        return Promise.resolve({ data: rows.slice(0, limit), error }).then(resolve);
      },
    };
    return builder;
  }
  return { supabase: { from: query } };
});

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function makeRows(count: number, resultText: string | null, isScored = resultText !== null) {
  return Array.from({ length: count }, (_, i) => ({
    id: `entry-${String(i).padStart(5, '0')}`,
    show_id: 'show-1',
    class_id: 'class-1',
    is_scored: isScored,
    result_text: resultText,
  }));
}

beforeEach(() => {
  db.rows = [];
  db.viewReads = 0;
});

describe('useShowStats', () => {
  it('reads every entry of a show with more than 1,000', async () => {
    db.rows = [...makeRows(2345, 'Q'), { ...makeRows(1, 'Q')[0], id: 'z', show_id: 'show-2' }];

    const { result } = renderHook(() => useShowStats('show-1'), { wrapper });

    await waitFor(() => expect(result.current.data).toHaveLength(2345));
  });
});

describe('useShowStatsAvailability', () => {
  it.each([
    ['no visible entries', [], { hasEntries: false, hasScoredEntries: false }],
    [
      "only another show's entries",
      [{ ...makeRows(1, 'Q')[0], show_id: 'show-2' }],
      { hasEntries: false, hasScoredEntries: false },
    ],
    ['unscored entries', makeRows(3, null), { hasEntries: true, hasScoredEntries: false }],
    [
      'scored runs whose results are withheld',
      makeRows(3, null, true),
      { hasEntries: true, hasScoredEntries: false },
    ],
    ['a visible result', makeRows(1200, 'NQ'), { hasEntries: true, hasScoredEntries: true }],
  ])('answers for %s', async (_label, rows, expected) => {
    db.rows = rows;

    const { result } = renderHook(() => useShowStatsAvailability('show-1'), { wrapper });

    await waitFor(() => expect(result.current.data).toEqual(expected));
  });

  it('asks once when the viewer has no entries to see', async () => {
    const { result } = renderHook(() => useShowStatsAvailability('show-1'), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(db.viewReads).toBe(1);
  });
});
