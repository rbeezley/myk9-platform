/**
 * MYK9-3252: the self check-in answers are read once at startup and kept fresh by one shared
 * refresh signal, not by every class download's `['classes']` invalidation.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const mockFrom = vi.fn();

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: new Proxy({}, { get: (_t, prop) => (prop === 'from' ? mockFrom : undefined) }),
}));

import {
  refreshSelfCheckinAfterClassSync,
  SELF_CHECKIN_REFRESH_MIN_AGE_MS,
  useSelfCheckinMap,
} from '@/hooks/queries/useSelfCheckinEnabled';
import { invalidatePostSyncQueries } from '@/providers/showEntriesPostSync';

/** `.in(key, ids)` answers one row per id; the show switch reads `showCheckin`. */
function routeTables(showCheckin: () => boolean) {
  const chain = (rows: (key: string, id: string) => Record<string, unknown>): unknown => {
    const handler: ProxyHandler<object> = {
      get(_t, prop) {
        if (prop === 'in') {
          return (key: string, ids: string[]) =>
            Promise.resolve({ data: ids.map(id => rows(key, id)), error: null });
        }
        return vi.fn(() => new Proxy({}, handler));
      },
    };
    return new Proxy({}, handler);
  };
  mockFrom.mockImplementation((table: string) => {
    if (table === 'classes') {
      return chain((_key, id) => ({ id, trial_id: 'trial-1', trials: { show_id: 'show-1' } }));
    }
    if (table === 'show_visibility_settings') {
      return chain(() => ({ show_id: 'show-1', self_checkin_enabled: showCheckin() }));
    }
    return chain(() => ({}));
  });
}

function mountTwentyClasses() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
  const ids = Array.from({ length: 20 }, (_, i) => `class-${i}`);
  const view = renderHook(() => useSelfCheckinMap(ids), { wrapper: Wrapper });
  return { queryClient, ids, ...view };
}

describe('self check-in refresh signal (MYK9-3252)', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('a class download right after the first read sends nothing', async () => {
    routeTables(() => true);
    const { queryClient } = mountTwentyClasses();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(mockFrom).toHaveBeenCalledTimes(4);

    // The cold-start burst: the class table's own key and the end-of-pass invalidation.
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['classes'] });
      await invalidatePostSyncQueries(queryClient, ['classes']);
      await refreshSelfCheckinAfterClassSync(queryClient);
    });
    expect(queryClient.isFetching()).toBe(0);
    expect(mockFrom).toHaveBeenCalledTimes(4);
  });

  it('a later class download re-reads every open answer in one four-read batch', async () => {
    let enabled = true;
    routeTables(() => enabled);
    const { queryClient, ids, result } = mountTwentyClasses();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(result.current[ids[0]!]).toBe(true);
    mockFrom.mockClear();

    enabled = false;
    await act(async () => {
      await refreshSelfCheckinAfterClassSync(
        queryClient,
        Date.now() + SELF_CHECKIN_REFRESH_MIN_AGE_MS
      );
    });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    expect(mockFrom).toHaveBeenCalledTimes(4);
    for (const id of ids) expect(result.current[id]).toBe(false);
  });

  it('the end-of-pass invalidation for a class download sends the refresh', async () => {
    routeTables(() => true);
    const { queryClient } = mountTwentyClasses();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    mockFrom.mockClear();

    const later = Date.now() + SELF_CHECKIN_REFRESH_MIN_AGE_MS;
    const now = vi.spyOn(Date, 'now').mockReturnValue(later);
    try {
      await act(async () => {
        await invalidatePostSyncQueries(queryClient, ['entries']);
      });
      expect(mockFrom).not.toHaveBeenCalled();
      await act(async () => {
        await invalidatePostSyncQueries(queryClient, ['classes']);
      });
    } finally {
      now.mockRestore();
    }
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(mockFrom).toHaveBeenCalledTimes(4);
  });

  it('an answer still being read is left to finish, not read twice', async () => {
    routeTables(() => true);
    const { queryClient } = mountTwentyClasses();
    // The first batch is in flight: a refresh now must not start a second one.
    expect(queryClient.isFetching()).toBeGreaterThan(0);
    await act(async () => {
      await refreshSelfCheckinAfterClassSync(
        queryClient,
        Date.now() + SELF_CHECKIN_REFRESH_MIN_AGE_MS
      );
    });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(mockFrom).toHaveBeenCalledTimes(4);
  });
});
