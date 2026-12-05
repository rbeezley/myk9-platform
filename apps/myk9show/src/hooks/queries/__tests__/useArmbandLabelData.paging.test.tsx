/**
 * MYK9-2778: PostgREST answers at most `max_rows` (1000) rows per request, so the
 * label read pages until a short page. A show with more numbered entries than one
 * page must get a label for every dog, and a failed later page is an error, never
 * a partial set of labels.
 */
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  /** Every entry row the server holds for the show. */
  rows: [] as Array<Record<string, unknown>>,
  /** When set, every page after the first answers with an error (retries included). */
  failLaterPages: false,
  /** One record per page request: the keyset cursor and the range it asked for. */
  requests: [] as Array<{ cursor: string | null; range: [number, number] }>,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      let cursor: string | null = null;
      let descending = false;
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'is', 'not']) chain[method] = () => chain;
      chain.order = (_column: string, options: { ascending: boolean }) => {
        descending = !options.ascending;
        return chain;
      };
      chain.lt = (_column: string, value: string) => {
        cursor = value;
        return chain;
      };
      chain.range = (from: number, to: number) => {
        state.requests.push({ cursor, range: [from, to] });
        if (state.failLaterPages && cursor) {
          return Promise.resolve({ data: null, error: { message: 'page failed' } });
        }
        const ordered = [...state.rows].sort((a, b) =>
          descending
            ? String(b.id).localeCompare(String(a.id))
            : String(a.id).localeCompare(String(b.id))
        );
        const remaining = cursor ? ordered.filter(row => String(row.id) < cursor!) : ordered;
        // The server's cap: never more than `max_rows` in one answer.
        return Promise.resolve({
          data: remaining.slice(from, Math.min(to + 1, 1000)),
          error: null,
        });
      };
      return chain;
    },
  },
}));
vi.mock('@/services/database/entries/serverHeldFlags', () => ({
  loadServerHeldEntryIds: async () => new Set<string>(),
}));
vi.mock('../useArmbandReplicaVerdicts', () => ({
  useArmbandReplicaVerdicts: () => ({ verdicts: new Map(), ready: true }),
}));
vi.mock('../useShowVenueWifi', () => ({
  useShowVenueWifi: () => ({ data: null, isLoading: false }),
}));

import { useArmbandLabelData } from '../useArmbandLabelData';

function entryRow(index: number): Record<string, unknown> {
  return {
    id: `entry-${String(index).padStart(5, '0')}`,
    dog_id: `dog-${index}`,
    armband: 100 + index,
    entry_status: 'entered',
    dog: { call_name: `Dog ${index}`, owner: null },
    class: null,
  };
}

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useArmbandLabelData paging (MYK9-2778)', () => {
  beforeEach(() => {
    state.rows = [];
    state.failLaterPages = false;
    state.requests = [];
  });

  it('labels every dog of a show with more numbered entries than one page', async () => {
    state.rows = Array.from({ length: 1500 }, (_, index) => entryRow(index));

    const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.isError).toBe(false);
    expect(result.current.entries).toHaveLength(1500);
    expect(new Set(result.current.entries.map(entry => entry.armband)).size).toBe(1500);
    // Two pages: the second asks for ids below the first page's last one.
    expect(state.requests).toEqual([
      { cursor: null, range: [0, 999] },
      { cursor: 'entry-00500', range: [0, 999] },
    ]);
  });

  it('reports an error, not a partial set of labels, when a later page fails', async () => {
    state.rows = Array.from({ length: 1500 }, (_, index) => entryRow(index));
    state.failLaterPages = true;

    const { result } = renderHook(() => useArmbandLabelData('show-1'), { wrapper });
    // The hook retries a failed read once, after react-query's one-second backoff.
    await waitFor(() => expect(result.current.isLoading).toBe(false), { timeout: 5000 });

    expect(result.current.isError).toBe(true);
    expect(result.current.entries).toEqual([]);
  });
});
