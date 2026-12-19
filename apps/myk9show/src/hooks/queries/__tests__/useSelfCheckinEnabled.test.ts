/**
 * Tests for useSelfCheckinEnabled hook.
 *
 * The hook reads from four separate Supabase table queries:
 *  1. classes (to get trial_id and show_id)
 *  2-4. Parallel: show_visibility_settings, trial_visibility_overrides, class_visibility_overrides
 *
 * Verifies the full cascade: class ?? trial ?? show ?? true
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import React from 'react';

// --- Supabase mock (must be set up before module imports) ---

const mockFrom = vi.fn();

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'from') return mockFrom;
        return undefined;
      },
    }
  ),
}));

// Import after mocks
import {
  useSelfCheckinEnabled,
  useSelfCheckinMap,
  useSelfCheckinStateMap,
} from '@/hooks/queries/useSelfCheckinEnabled';

// --- Helpers ---

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const Wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
  return { queryClient, Wrapper };
}

/** Builds a chainable mock that resolves with data when awaited. */
function makeQueryChain(resolved: { data: unknown; error: unknown }) {
  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      if (prop === 'in') {
        return (key: string, ids: string[]) =>
          makeQueryChain({
            ...resolved,
            data: resolved.data ? ids.map(id => ({ ...Object(resolved.data), [key]: id })) : [],
          });
      }
      if (prop === 'then') {
        return (resolve: (v: unknown) => void) => resolve(resolved);
      }
      return vi.fn(() => new Proxy({}, handler));
    },
  };
  return new Proxy({}, handler);
}

/**
 * Set up `mockFrom` using table name routing to handle the fact that
 * the three visibility queries run in parallel (Promise.all).
 *
 * Route by table name:
 *  - 'classes'                    → classRow
 *  - 'show_visibility_settings'   → show checkin value
 *  - 'trial_visibility_overrides' → trial checkin value
 *  - 'class_visibility_overrides' → class checkin value
 */
function setupMockFrom(opts: {
  classRow: { trial_id: string; trials: { show_id: string } } | null;
  showCheckin: boolean | null;
  trialCheckin: boolean | null;
  classCheckin: boolean | null;
}) {
  mockFrom.mockImplementation((tableName: string) => {
    switch (tableName) {
      case 'classes':
        return makeQueryChain({
          data: opts.classRow,
          error: opts.classRow ? null : { message: 'not found' },
        });
      case 'show_visibility_settings':
        return makeQueryChain({
          data: opts.showCheckin !== null ? { self_checkin_enabled: opts.showCheckin } : null,
          error: null,
        });
      case 'trial_visibility_overrides':
        return makeQueryChain({
          data: opts.trialCheckin !== null ? { self_checkin_enabled: opts.trialCheckin } : null,
          error: null,
        });
      case 'class_visibility_overrides':
        return makeQueryChain({
          data: opts.classCheckin !== null ? { self_checkin_enabled: opts.classCheckin } : null,
          error: null,
        });
      default:
        return makeQueryChain({ data: null, error: null });
    }
  });
}

const CLASS_ROW = { trial_id: 'trial-1', trials: { show_id: 'show-1' } };

// --- Tests ---

describe('useSelfCheckinEnabled', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('loads twenty classes with four bounded reads and retains individual query keys', async () => {
    setupMockFrom({
      classRow: CLASS_ROW,
      showCheckin: false,
      trialCheckin: null,
      classCheckin: null,
    });
    const ids = Array.from({ length: 20 }, (_, i) => `class-${i}`);
    const { queryClient, Wrapper } = makeWrapper();
    const { result } = renderHook(() => useSelfCheckinMap(ids), { wrapper: Wrapper });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(mockFrom).toHaveBeenCalledTimes(4);
    for (const id of ids) {
      expect(result.current[id]).toBe(false);
      expect(queryClient.getQueryData(['self-checkin', id])).toBe(false);
    }

    // Replication no longer re-reads these every pass, so an open screen refreshes on its own.
    const options = queryClient
      .getQueryCache()
      .find({ queryKey: ['self-checkin', ids[0]] })?.options;
    expect(options?.refetchInterval).toBe(5 * 60 * 1000);
    expect(options?.refetchOnWindowFocus).toBe(true);
  });

  describe('null classId', () => {
    it('does not fetch and defaults to enabled=true', () => {
      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled(null), { wrapper: Wrapper });

      expect(result.current.enabled).toBe(true);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.reason).toBeUndefined();
      expect(mockFrom).not.toHaveBeenCalled();
    });
  });

  describe('default (no rows)', () => {
    it('returns enabled=true when all three visibility tables have no row', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: null,
        trialCheckin: null,
        classCheckin: null,
      });

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.enabled).toBe(true);
      expect(result.current.reason).toBeUndefined();
    });
  });

  describe('show-level disabled', () => {
    it('returns enabled=false when show disables and no overrides', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: false,
        trialCheckin: null,
        classCheckin: null,
      });

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.enabled).toBe(false);
      expect(result.current.reason).toBe('Check-in disabled by show management');
    });
  });

  describe('trial overrides show', () => {
    it('trial enabled=true overrides show disabled', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: false,
        trialCheckin: true,
        classCheckin: null,
      });

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.enabled).toBe(true);
    });

    it('trial disabled=false overrides show enabled', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: true,
        trialCheckin: false,
        classCheckin: null,
      });

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.enabled).toBe(false);
    });
  });

  describe('class overrides trial', () => {
    it('class enabled=true overrides trial disabled', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: false,
        trialCheckin: false,
        classCheckin: true,
      });

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.enabled).toBe(true);
    });

    it('class disabled=false overrides trial enabled', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: true,
        trialCheckin: true,
        classCheckin: false,
      });

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.enabled).toBe(false);
    });
  });

  describe('null at class/trial falls through to show', () => {
    it('null class, null trial, show=false → disabled', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: false,
        trialCheckin: null,
        classCheckin: null,
      });

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.enabled).toBe(false);
    });

    it('null class, trial=false, show=true → disabled (trial wins)', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: true,
        trialCheckin: false,
        classCheckin: null,
      });

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.enabled).toBe(false);
    });
  });

  describe('fail-closed on class lookup failure', () => {
    it('disables cached enabled settings when a refresh fails and recovers after retry', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: true,
        trialCheckin: null,
        classCheckin: null,
      });

      const { queryClient, Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.enabled).toBe(true);

      mockFrom.mockReturnValue(
        makeQueryChain({ data: null, error: { message: 'settings read failed' } })
      );
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: ['self-checkin', 'class-1'] });
      });

      await waitFor(() => expect(result.current.enabled).toBe(false));
      expect(result.current.reason).toBe('Unable to load check-in settings. Please try again.');

      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: true,
        trialCheckin: null,
        classCheckin: null,
      });
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: ['self-checkin', 'class-1'] });
      });

      await waitFor(() => expect(result.current.enabled).toBe(true));
      expect(result.current.reason).toBeUndefined();
    });

    it('returns enabled=false when class row cannot be fetched', async () => {
      mockFrom.mockReturnValue(makeQueryChain({ data: null, error: { message: 'not found' } }));

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinEnabled('class-1'), { wrapper: Wrapper });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(result.current.enabled).toBe(false);
      expect(result.current.reason).toBe('Unable to load check-in settings. Please try again.');
    });

    it('marks a failed class disabled in the batch map', async () => {
      mockFrom.mockReturnValue(makeQueryChain({ data: null, error: { message: 'not found' } }));

      const { Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinMap(['class-1']), {
        wrapper: Wrapper,
      });

      await waitFor(() => expect(result.current['class-1']).toBe(false));
    });

    it('also disables cached enabled settings in the batch map after a refresh error', async () => {
      setupMockFrom({
        classRow: CLASS_ROW,
        showCheckin: true,
        trialCheckin: null,
        classCheckin: null,
      });
      const { queryClient, Wrapper } = makeWrapper();
      const { result } = renderHook(() => useSelfCheckinMap(['class-1']), { wrapper: Wrapper });
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect(result.current['class-1']).toBe(true);

      mockFrom.mockReturnValue(
        makeQueryChain({ data: null, error: { message: 'settings read failed' } })
      );
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: ['self-checkin', 'class-1'] });
      });

      await waitFor(() => expect(result.current['class-1']).toBe(false));
    });
  });

  describe('pending settings', () => {
    it('preserves the optimistic standalone result while the initial request is loading', () => {
      mockFrom.mockReturnValue({
        select: () => ({
          eq: () => ({ single: () => new Promise(() => undefined) }),
        }),
      });
      const { queryClient, Wrapper } = makeWrapper();
      const { result, unmount } = renderHook(() => useSelfCheckinEnabled('class-1'), {
        wrapper: Wrapper,
      });

      expect(result.current).toEqual({ enabled: true, reason: undefined, isLoading: true });
      unmount();
      queryClient.clear();
    });

    it('preserves the optimistic batch-map result when a cold offline query is paused', () => {
      const wasOnline = onlineManager.isOnline();
      const { queryClient, Wrapper } = makeWrapper();
      onlineManager.setOnline(false);
      try {
        const { result, unmount } = renderHook(() => useSelfCheckinMap(['class-1']), {
          wrapper: Wrapper,
        });

        expect(result.current['class-1']).toBe(true);
        expect(mockFrom).not.toHaveBeenCalled();
        unmount();
      } finally {
        queryClient.clear();
        onlineManager.setOnline(wasOnline);
      }
    });
  });
});

// MYK9-800 follow-up P1 (Codex): `useSelfCheckinMap` intentionally fails
// open while loading (My Shows' day check-in gate), but the exhibitor
// self-check-in gate on `AtShowClassListPage` must never fall open on an
// unresolved answer — not while loading, not on a batch-query error, and not
// offline (a server RPC has no replicated fallback). `useSelfCheckinStateMap`
// exists for that caller: 'unknown' replaces every case that would otherwise
// need a `?? true`/`?? false` guess.
describe('useSelfCheckinStateMap', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('resolves to "allowed" when the cascade is open', async () => {
    setupMockFrom({
      classRow: CLASS_ROW,
      showCheckin: null,
      trialCheckin: null,
      classCheckin: null,
    });
    const { queryClient, Wrapper } = makeWrapper();
    const { result } = renderHook(() => useSelfCheckinStateMap(['class-1']), { wrapper: Wrapper });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    expect(result.current['class-1']).toBe('allowed');
  });

  it('resolves to "not-allowed" when the cascade reports the class closed', async () => {
    setupMockFrom({
      classRow: CLASS_ROW,
      showCheckin: false,
      trialCheckin: null,
      classCheckin: null,
    });
    const { queryClient, Wrapper } = makeWrapper();
    const { result } = renderHook(() => useSelfCheckinStateMap(['class-1']), { wrapper: Wrapper });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    expect(result.current['class-1']).toBe('not-allowed');
  });

  it('resolves to "unknown", never "allowed", when the batch query errors', async () => {
    mockFrom.mockReturnValue(makeQueryChain({ data: null, error: { message: 'not found' } }));

    const { Wrapper } = makeWrapper();
    const { result } = renderHook(() => useSelfCheckinStateMap(['class-1']), { wrapper: Wrapper });

    await waitFor(() => expect(result.current['class-1']).toBe('unknown'));
  });

  it('resolves to "unknown" while the initial request is still loading', () => {
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({ single: () => new Promise(() => undefined) }),
      }),
    });
    const { queryClient, Wrapper } = makeWrapper();
    const { result, unmount } = renderHook(() => useSelfCheckinStateMap(['class-1']), {
      wrapper: Wrapper,
    });

    expect(result.current['class-1']).toBe('unknown');
    unmount();
    queryClient.clear();
  });

  it('resolves to "unknown", never "allowed", for a cold offline query (server RPC has no replicated fallback)', () => {
    const wasOnline = onlineManager.isOnline();
    const { queryClient, Wrapper } = makeWrapper();
    onlineManager.setOnline(false);
    try {
      const { result, unmount } = renderHook(() => useSelfCheckinStateMap(['class-1']), {
        wrapper: Wrapper,
      });

      expect(result.current['class-1']).toBe('unknown');
      expect(mockFrom).not.toHaveBeenCalled();
      unmount();
    } finally {
      queryClient.clear();
      onlineManager.setOnline(wasOnline);
    }
  });

  it('recovers to "allowed" once a failed refresh succeeds', async () => {
    mockFrom.mockReturnValue(makeQueryChain({ data: null, error: { message: 'not found' } }));
    const { queryClient, Wrapper } = makeWrapper();
    const { result } = renderHook(() => useSelfCheckinStateMap(['class-1']), { wrapper: Wrapper });
    await waitFor(() => expect(result.current['class-1']).toBe('unknown'));

    setupMockFrom({
      classRow: CLASS_ROW,
      showCheckin: null,
      trialCheckin: null,
      classCheckin: null,
    });
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['self-checkin', 'class-1'] });
    });

    await waitFor(() => expect(result.current['class-1']).toBe('allowed'));
  });
});
