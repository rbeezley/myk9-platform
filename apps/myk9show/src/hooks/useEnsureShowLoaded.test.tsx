import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PastShowLoadState } from '@/services/replication/pastShowLoader';

const mocks = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string; is_anonymous?: boolean } | null,
  flag: { replicationSkipPastShows: true },
  ensure: vi.fn(),
}));
vi.mock('@/config/features', () => ({ features: mocks.flag }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: mocks.user, getUserRoles: () => [] }),
}));
vi.mock('@/services/replication/pastShowLoader', () => ({
  ensureShowLoaded: mocks.ensure,
  PAST_SHOW_RETRY_EVENT: 'myk9:past-show-retry',
  ATTENDED_SHOW_LOADED_EVENT: 'myk9:attended-show-loaded',
}));

import { useEnsureShowLoaded } from './useEnsureShowLoaded';

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

describe('useEnsureShowLoaded (MYK9-2933)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.user = { id: 'u1' };
    mocks.flag.replicationSkipPastShows = true;
    mocks.ensure.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers ready at once for a guest, a missing id or the flag off, and never loads', () => {
    mocks.user = { id: 'g', is_anonymous: true };
    expect(renderHook(() => useEnsureShowLoaded('s1'), { wrapper }).result.current).toBe('ready');
    mocks.user = { id: 'u1' };
    expect(renderHook(() => useEnsureShowLoaded(undefined), { wrapper }).result.current).toBe(
      'ready'
    );
    mocks.flag.replicationSkipPastShows = false;
    expect(renderHook(() => useEnsureShowLoaded('s1'), { wrapper }).result.current).toBe('ready');
    expect(mocks.ensure).not.toHaveBeenCalled();
  });

  it('holds loading while the show row is pending, then lets the page show what it has', async () => {
    mocks.ensure.mockResolvedValue('pending' satisfies PastShowLoadState);
    const { result } = renderHook(() => useEnsureShowLoaded('s1'), { wrapper });
    await act(async () => {});
    expect(result.current).toBe('loading');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(result.current).toBe('loading');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(result.current).toBe('ready');
    // The retries carry on, and the show loads when its row arrives.
    mocks.ensure.mockResolvedValue('loaded' satisfies PastShowLoadState);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(result.current).toBe('loaded');
  });

  it('reports downloading when the network pass starts', async () => {
    mocks.ensure.mockImplementation(
      async (_id: string, _online: boolean | undefined, started?: () => void) => {
        started?.();
        return new Promise<PastShowLoadState>(() => {});
      }
    );
    const { result } = renderHook(() => useEnsureShowLoaded('s1'), { wrapper });
    await act(async () => {});
    expect(result.current).toBe('downloading');
  });
});
