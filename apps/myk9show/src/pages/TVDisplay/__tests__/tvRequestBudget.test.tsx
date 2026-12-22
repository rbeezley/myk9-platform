/**
 * The venue board's request budget (MYK9-3331): a show with a live class and a finalized one,
 * counted at the two Supabase clients. Every entry in a count is one HTTP read.
 */
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createChainableQuery,
  mockPublicSupabase,
  mockSupabase,
  resetMockSupabase,
} from '@/test/mocks/supabase';
import {
  subscribeToShowChanges,
  type ShowChangeListener,
  type ShowChangeStatusListener,
  type ShowChangeTable,
} from '@/features/show-live-sync/showChangeSignal';
import { TV_SIGNAL_COLLECT_MS } from '../tvRefresher';
import { useTVData } from '../useTVData';
import { useTVResults } from '../useTVResults';
import { useTVRealtime } from '../useTVRealtime';

vi.mock('@/features/show-live-sync/showChangeSignal', () => ({
  subscribeToShowChanges: vi.fn(),
}));

/** shows, live classes, board entries, counts, finalized classes, counts, 2 results, judges. */
const READS_PER_REFRESH = 9;
const READ_MS = 100;
let readMs = READ_MS;

function later<T>(value: T) {
  return new Promise<T>(resolve => setTimeout(() => resolve(value), readMs));
}

function slowQuery(data: unknown) {
  const query = createChainableQuery({ data, error: null });
  return new Proxy(query, {
    get(target, prop) {
      if (prop === 'then') {
        return (resolve: (value: unknown) => void) =>
          void later({ data, error: null }).then(resolve);
      }
      const method = Reflect.get(target, prop) as (...args: unknown[]) => unknown;
      return (...args: unknown[]) => {
        method(...args);
        return slowQuery(data);
      };
    },
  });
}

let scored = 1;

function mockShow() {
  mockSupabase.from.mockImplementation((table: string) => {
    if (table === 'shows') {
      return slowQuery({ id: 'show-1', name: 'Trial', start_date: null, end_date: null });
    }
    return slowQuery([
      {
        id: 'class-1',
        version: 1,
        name: 'Novice',
        element: 'Container',
        level: 'Novice',
        status: 'in_progress',
        scored_count: 0,
        start_time: null,
        results_released_at: null,
        judge_signed_off_at: null,
        trials: { trial_date: null, trial_number: '1' },
      },
    ]);
  });
  mockSupabase.rpc.mockImplementation((name: string) => {
    if (name === 'tv_class_entry_counts') {
      return later({
        data: [{ class_id: 'class-1', entry_count: 9, scored_count: scored }],
        error: null,
      });
    }
    return later({ data: [], error: null });
  });
  mockPublicSupabase.from.mockImplementation(() => slowQuery([]));
}

const reads = () =>
  mockSupabase.from.mock.calls.length +
  mockSupabase.rpc.mock.calls.length +
  mockPublicSupabase.from.mock.calls.length;

const judgeReads = () =>
  mockSupabase.rpc.mock.calls.filter(([name]) => name === 'get_show_judges').length;

describe('TV board request budget', () => {
  let signal: ShowChangeListener;
  let status: ShowChangeStatusListener;

  const send = (table: ShowChangeTable) => act(() => signal({ table }));
  const settle = (ms = 5_000) => act(() => vi.advanceTimersByTimeAsync(ms));

  async function mountBoard() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = renderHook(
      () => {
        const data = useTVData('show-1');
        const results = useTVResults('show-1');
        useTVRealtime('show-1');
        return { data, results };
      },
      {
        wrapper: ({ children }: { children: React.ReactNode }) =>
          React.createElement(QueryClientProvider, { client }, children),
      }
    );
    await act(async () => status('SUBSCRIBED'));
    return view;
  }

  function clearReads() {
    mockSupabase.from.mockClear();
    mockSupabase.rpc.mockClear();
    mockPublicSupabase.from.mockClear();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    resetMockSupabase();
    scored = 1;
    readMs = READ_MS;
    mockShow();
    vi.mocked(subscribeToShowChanges).mockImplementation((_showId, onChange, onStatus) => {
      signal = onChange;
      status = onStatus!;
      return vi.fn();
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads nothing for a paperwork signal', async () => {
    await mountBoard();
    await settle();
    clearReads();

    send('paperwork_prints');
    await settle();

    expect(reads()).toBe(0);
  });

  it('reads once for a burst, with one judge lookup', async () => {
    await mountBoard();
    await settle();
    clearReads();

    for (let i = 0; i < 10; i++) send(i % 2 ? 'entries' : 'classes');
    await settle();

    expect(reads()).toBe(READS_PER_REFRESH);
    expect(judgeReads()).toBe(1);
  });

  it('adds one trailing read for changes that land during a refresh, and shows the last', async () => {
    const view = await mountBoard();
    await settle();
    clearReads();

    send('entries');
    // Far enough into the refresh that it has read its counts, with the old value.
    await settle(TV_SIGNAL_COLLECT_MS + READ_MS * 2.5);
    scored = 2;
    for (let i = 0; i < 5; i++) send('entries');
    await settle();

    expect(reads()).toBe(2 * READS_PER_REFRESH);
    expect(view.result.current.data.classes[0]?.scoredCount).toBe(2);
  });

  it('does not lose a change that arrives during the first load', async () => {
    // Slow enough that the first load is still running when the signal's refresh is due.
    readMs = TV_SIGNAL_COLLECT_MS * 2;
    const view = await mountBoard();
    // The load has asked for its counts and got the old value.
    await settle(readMs * 2.1);
    scored = 2;
    send('entries');
    await settle(readMs * 10);

    expect(view.result.current.data.classes[0]?.scoredCount).toBe(2);
  });

  it('polls once per tick while disconnected and catches up at once on reconnect', async () => {
    await mountBoard();
    await settle();
    clearReads();

    act(() => status('CHANNEL_ERROR'));
    await settle(30_000 + 5_000);
    expect(reads()).toBe(READS_PER_REFRESH);

    clearReads();
    await act(async () => status('SUBSCRIBED'));
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(mockSupabase.from).toHaveBeenCalledWith('shows');
  });
});
