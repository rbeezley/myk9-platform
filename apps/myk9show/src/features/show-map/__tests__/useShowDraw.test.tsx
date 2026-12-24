import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '@/test/utils/testUtils';

import { useShowDraw } from '../useShowDraw';

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));

const show = {
  entry_method: 'random_draw',
  status: 'published',
  draw_close_date: '2020-01-02',
  entry_close_date: '2099-01-01',
  draw_held_on: null,
  draw_held_time: null,
  trials: [{ id: 't1', timezone: 'America/Chicago' }],
};

function server(row: unknown, runs: unknown[]) {
  mocks.from.mockImplementation((table: string) => ({
    select: () => ({
      eq: () =>
        table === 'shows'
          ? { maybeSingle: async () => ({ data: row, error: null }) }
          : { limit: async () => ({ data: runs, error: null }) },
    }),
  }));
}

function mount() {
  const client = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return { client, ...renderHook(() => useShowDraw('show-1'), { wrapper }) };
}

/** What React Query would wait before reading again, as the hook's own option answers it. */
function pollEvery(client: ReturnType<typeof createTestQueryClient>) {
  const query = client.getQueryCache().findAll()[0]!;
  const interval = query.observers[0]!.options.refetchInterval;
  return typeof interval === 'function' ? interval(query) : interval;
}

describe('useShowDraw (MYK9-3423)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.rpc.mockReset().mockResolvedValue({ data: true, error: null });
  });

  it('reports the draw as due once the server says the draw period ended', async () => {
    server(show, []);
    const { result } = mount();
    await waitFor(() => expect(result.current.due?.label).toBe('Run the random draw'));
    expect(result.current.draw).toEqual({ run: false });
    expect(mocks.rpc).toHaveBeenCalledWith('show_draw_period_ended', { p_show_id: 'show-1' });
  });

  it('keeps the row but drops the reminder once the draw has run', async () => {
    server(show, [{ run_at: '2020-01-03' }]);
    const { result } = mount();
    await waitFor(() => expect(result.current.draw).toEqual({ run: true }));
    expect(result.current.due).toBeNull();
  });

  it('asks nothing more about a first-received show', async () => {
    server({ ...show, entry_method: 'first_received' }, []);
    const { result } = mount();
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.draw).toBeUndefined();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalledWith('draw_runs');
  });

  it('does not call a draw show clear when the rest of the read fails', async () => {
    server(show, []);
    mocks.rpc.mockResolvedValue({ data: null, error: new Error('offline') });
    const { result } = mount();
    await waitFor(() => expect(result.current.unread).toBe(true));
    expect(result.current.due).toBeNull();
  });

  it('remembers a draw show for a later visit that cannot reach the server', async () => {
    server(show, []);
    const first = mount();
    await waitFor(() => expect(first.result.current.draw).toEqual({ run: false }));
    mocks.from.mockImplementation(() => {
      throw new Error('offline');
    });
    const later = mount();
    await waitFor(() => expect(later.result.current.unread).toBe(true));
  });

  it('stays quiet about a show it never knew to be a draw show', async () => {
    mocks.from.mockImplementation(() => {
      throw new Error('offline');
    });
    const { result } = mount();
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.unread).toBe(false);
  });

  it('neither waits for nor reports unchecked a closed show whose draw never ran', async () => {
    window.localStorage.setItem('myk9.drawAwaiting.v1.show-1', '1');
    server({ ...show, status: 'completed' }, []);
    const { result, client } = mount();
    await waitFor(() => expect(result.current.draw).toEqual({ run: false }));
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('myk9.drawAwaiting.v1.show-1')).toBeNull();
    expect(pollEvery(client)).toBe(false);

    mocks.from.mockImplementation(() => {
      throw new Error('offline');
    });
    await act(() => client.refetchQueries());
    expect(client.getQueryCache().findAll()[0]!.state.status).toBe('error');
    expect(result.current.unread).toBe(false);
  });

  it('keeps re-reading an open show whose draw is still to run', async () => {
    server(show, []);
    const { result, client } = mount();
    await waitFor(() => expect(result.current.draw).toEqual({ run: false }));
    expect(pollEvery(client)).toBe(60_000);
  });
});
