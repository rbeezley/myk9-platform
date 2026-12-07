import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

const subscribeToShowChanges = vi.hoisted(() => vi.fn());
vi.mock('@/features/show-live-sync/showChangeSignal', () => ({ subscribeToShowChanges }));

import { useAtShowExhibitorDogs } from './useAtShowExhibitorDogs';

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  rpc.mockReset();
  subscribeToShowChanges.mockReset();
  subscribeToShowChanges.mockReturnValue(() => {});
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  random = vi.spyOn(Math, 'random').mockReturnValue(0);
});

afterEach(() => {
  vi.useRealTimers();
  random.mockRestore();
  setVisibility(undefined);
});

let random: ReturnType<typeof vi.spyOn>;

function setVisibility(state: DocumentVisibilityState | undefined) {
  if (state === undefined) {
    Reflect.deleteProperty(document, 'visibilityState');
    return;
  }
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
}

describe('useAtShowExhibitorDogs', () => {
  it('calls the privacy-reviewed function with the show id and groups the rows', async () => {
    rpc.mockResolvedValue({
      data: [
        {
          armband: '7',
          call_name: 'Friend',
          breed: 'Poodle',
          handler_name: 'Pat',
          class_id: 'c1',
          class_name: 'Container Novice',
          trial_name: 'Trial A',
          trial_date: '2026-11-01',
          check_in_status: 'no-status',
        },
      ],
      error: null,
    });
    const { result } = renderHook(() => useAtShowExhibitorDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.dogs).toHaveLength(1));
    expect(rpc).toHaveBeenCalledWith('show_dogs_limited_view', {
      p_show_id: 's1',
      p_offset: 0,
      p_limit: 1000,
    });
    expect(result.current.dogs[0]).toMatchObject({ dogName: 'Friend', armband: '7' });
  });

  it('pages until a short page so a big show is not truncated', async () => {
    const row = (armband: string) => ({
      armband,
      call_name: `Dog${armband}`,
      breed: 'Poodle',
      handler_name: 'Pat',
      class_id: 'c1',
      class_name: 'Container Novice',
      trial_name: 'Trial A',
      trial_date: '2026-11-01',
      check_in_status: null,
    });
    const full = Array.from({ length: 1000 }, (_, i) => row(String(i + 1)));
    rpc
      .mockResolvedValueOnce({ data: full, error: null })
      .mockResolvedValueOnce({ data: [row('1001')], error: null });
    const { result } = renderHook(() => useAtShowExhibitorDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.dogs).toHaveLength(1001));
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith('show_dogs_limited_view', {
      p_show_id: 's1',
      p_offset: 1000,
      p_limit: 1000,
    });
  });

  it('reports a failed read instead of an empty show', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('offline') });
    const { result } = renderHook(() => useAtShowExhibitorDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.loadFailed).toBe(true));
    expect(result.current.dogs).toEqual([]);
  });

  it('does not call the function without a show', () => {
    renderHook(() => useAtShowExhibitorDogs(undefined), { wrapper });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('polls the whole-show read at most once every 5 minutes', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { result } = renderHook(() => useAtShowExhibitorDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    const options = client.getQueryCache().find({ queryKey: ['at-show', 'exhibitor-dogs', 's1'] })
      ?.observers[0]?.options;
    expect(options?.refetchInterval).toBe(300_000);
    expect(options?.staleTime).toBe(300_000);
    expect(options?.refetchOnWindowFocus).not.toBe('always');
    expect(options?.refetchOnReconnect).toBe(true);
  });

  it('re-reads the show at most once a minute while the show changes, not per signal', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { result } = renderHook(() => useAtShowExhibitorDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(subscribeToShowChanges).toHaveBeenCalledWith('s1', expect.any(Function));
    expect(rpc).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    const onSignal = subscribeToShowChanges.mock.calls[0][1] as (signal: { table: string }) => void;
    act(() => {
      onSignal({ table: 'entries' });
      onSignal({ table: 'entries' });
      onSignal({ table: 'classes' });
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_000);
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('ignores paperwork print signals and unsubscribes on unmount', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const unsubscribe = vi.fn();
    subscribeToShowChanges.mockReturnValue(unsubscribe);
    const { result, unmount } = renderHook(() => useAtShowExhibitorDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    vi.useFakeTimers();
    const onSignal = subscribeToShowChanges.mock.calls[0][1] as (signal: { table: string }) => void;
    act(() => onSignal({ table: 'paperwork_prints' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(70_000);
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('offsets each phone by a per-device delay so phones do not read the show together', async () => {
    random.mockReturnValue(0.5); // 10 s of the 20 s spread
    rpc.mockResolvedValue({ data: [], error: null });
    const { result } = renderHook(() => useAtShowExhibitorDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    vi.useFakeTimers();
    const onSignal = subscribeToShowChanges.mock.calls[0][1] as (signal: { table: string }) => void;
    act(() => onSignal({ table: 'entries' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(69_000);
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('does not read the show while the tab is hidden, and reads once when it is shown', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const { result } = renderHook(() => useAtShowExhibitorDogs('s1'), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    vi.useFakeTimers();
    setVisibility('hidden');
    const onSignal = subscribeToShowChanges.mock.calls[0][1] as (signal: { table: string }) => void;
    act(() => onSignal({ table: 'entries' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    act(() => onSignal({ table: 'entries' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(rpc).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('does not subscribe without a show', () => {
    renderHook(() => useAtShowExhibitorDogs(undefined), { wrapper });
    expect(subscribeToShowChanges).not.toHaveBeenCalled();
  });
});
