// MYK9-3505: the server returns at most 1,000 rows per response, so a large show's
// results file must be read in pages, and a failed page must never give a short file.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { useAKCSubmissionData } from '../useAKCSubmissionData';
import { ID_CHUNK_SIZE } from '@/utils/chunkIds';

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'auth-user-1' } }),
}));

const mockSupabase = vi.hoisted(() => ({ from: vi.fn() }));

vi.mock('@/services/database/supabaseClient', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/supabaseClient')>()),
  supabase: mockSupabase,
}));

const SERVER_MAX_ROWS = 1000;
const RUNS = 1001;

type Row = Record<string, unknown> & { id: string };

const pad = (n: number) => String(n).padStart(5, '0');
const indexes = Array.from({ length: RUNS }, (_, i) => i);

const TABLES: Record<string, Row[]> = {
  shows: [{ id: 'show-1', name: 'Big Trial', club_id: null, clubs: null }],
  people: indexes.map(i => ({ id: `owner-${pad(i)}`, first_name: 'Owner', last_name: pad(i) })),
  trials: [{ id: 't1', event_number: 'E1', date: '2026-05-10', trial_number: '1', name: 'T1' }],
  classes: [{ id: 'c1', element: 'Container', level: 'Novice', section: 'A', trial_id: 't1' }],
  view_authenticated_entry_results: indexes.map(i => ({
    id: `entry-${pad(i)}`,
    dog_id: `dog-${pad(i)}`,
    class_id: 'c1',
    trial_id: 't1',
    armband: String(100 + i),
    result_status: 'Q',
    entry_status: 'accepted',
    check_in_status: 'present',
    run_order: i + 1,
  })),
  dogs: indexes.map(i => ({ id: `dog-${pad(i)}`, owner_id: `owner-${pad(i)}`, call_name: 'Rex' })),
  dog_registrations: indexes.map(i => ({
    id: `reg-${pad(i)}`,
    dog_id: `dog-${pad(i)}`,
    organization: 'AKC',
    registration_number: `HP${pad(i)}`,
  })),
};

let idListSizes: number[] = [];
/** Table name whose Nth request (1-based) fails. */
let failure: { table: string; request: number } | null = null;

/** A PostgREST stand-in: filters by id lists and keyset, then cuts at max_rows. */
function fakeServer() {
  const requests = new Map<string, number>();
  mockSupabase.from.mockImplementation((table: string) => {
    let rows = TABLES[table] ?? [];
    let single = false;
    const respond = () => {
      const count = (requests.get(table) ?? 0) + 1;
      requests.set(table, count);
      if (failure?.table === table && failure.request === count) {
        return { data: null, error: { message: 'page failed' } };
      }
      const page = rows.slice(0, SERVER_MAX_ROWS);
      return { data: single ? (page[0] ?? null) : page, error: null };
    };
    const builder = {
      select: () => builder,
      eq: () => builder,
      is: () => builder,
      in: (column: string, values: string[]) => {
        idListSizes.push(values.length);
        const wanted = new Set(values);
        rows = rows.filter(row => wanted.has(String(row[column])));
        return builder;
      },
      order: (column: string, options?: { ascending?: boolean }) => {
        const direction = options?.ascending === false ? -1 : 1;
        rows = [...rows].sort(
          (a, b) => direction * String(a[column]).localeCompare(String(b[column]))
        );
        return builder;
      },
      lt: (column: string, value: string) => {
        rows = rows.filter(row => String(row[column]) < value);
        return builder;
      },
      range: (from: number, to: number) => {
        rows = rows.slice(from, to + 1);
        return builder;
      },
      single: () => {
        single = true;
        return builder;
      },
      maybeSingle: () => {
        single = true;
        return builder;
      },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(respond()).then(resolve, reject),
    };
    return builder;
  });
}

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return React.createElement(QueryClientProvider, { client }, children);
}

describe('useAKCSubmissionData past the server row limit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    idListSizes = [];
    failure = null;
    fakeServer();
  });

  it('holds every run of a show with more than 1,000 result rows', async () => {
    const { result } = renderHook(() => useAKCSubmissionData('show-1'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true), { timeout: 5000 });

    const entries = result.current.data!.entries;
    expect(entries).toHaveLength(RUNS);
    expect(new Set(entries.map(e => e.registrationNumber)).size).toBe(RUNS);
    expect(entries.every(e => e.ownerName?.startsWith('Owner '))).toBe(true);
    expect(entries.map(e => e.armbandNumber)).toEqual(indexes.map(i => 100 + i));
    expect(Math.max(...idListSizes)).toBeLessThanOrEqual(ID_CHUNK_SIZE);
  });

  it.each([
    ['view_authenticated_entry_results', 2],
    ['dogs', 2],
    ['dog_registrations', 2],
    ['people', 3], // request 1 is the signed-in secretary's profile
  ])('gives no data, never a short file, when a %s read fails', async (table, request) => {
    failure = { table, request };

    const { result } = renderHook(() => useAKCSubmissionData('show-1'), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 5000 });
    expect(result.current.data).toBeUndefined();
  });
});
