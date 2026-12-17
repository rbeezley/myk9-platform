/**
 * MYK9-3138: the armband labels must not wait on the venue WiFi read with no internet. The
 * production hook is used here (the sibling offline test mocks it, which hid a live stall).
 */
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';

const state = vi.hoisted(() => ({
  deviceRows: [] as Array<Record<string, unknown>>,
  deviceError: null as unknown,
  deviceRead: vi.fn(),
  serverCalls: 0,
  serverError: null as unknown,
  heldCalls: 0,
  wifiCalls: 0,
  online: false,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      state.serverCalls += 1;
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'is', 'not', 'filter', 'order', 'lt', 'range']) {
        chain[method] = () => chain;
      }
      chain.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve(
          state.serverError ? { data: null, error: state.serverError } : { data: [], error: null }
        ).then(resolve);
      return chain;
    },
  },
}));
vi.mock('../readArmbandDeviceEntries', () => ({
  readArmbandDeviceEntries: async (showId: string) => {
    state.deviceRead(showId);
    if (state.deviceError) throw state.deviceError;
    return state.deviceRows;
  },
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    getEntriesByShow: async () => [],
    subscribe: () => () => undefined,
  },
}));
vi.mock('@/services/database/entries/serverHeldFlags', () => ({
  loadServerHeldEntryIds: async () => {
    state.heldCalls += 1;
    return new Set<string>();
  },
}));
// The real venue WiFi hook runs, against a server read that never answers: a page that booted
// offline leaves TanStack's onlineManager reporting online, so the read starts and hangs.
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: () => {
      state.wifiCalls += 1;
      return {
        select: () => ({ eq: () => ({ single: () => new Promise(() => undefined) }) }),
      };
    },
  },
}));

import { useArmbandLabelData } from '../useArmbandLabelData';

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <NetworkStatusTestProvider value={{ isOnline: state.online, quality: null }}>
          {children}
        </NetworkStatusTestProvider>
      </QueryClientProvider>
    );
  };
}

describe('useArmbandLabelData venue WiFi read with no internet (MYK9-3138)', () => {
  beforeEach(() => {
    state.deviceRows = [];
    state.deviceError = null;
    state.deviceRead.mockClear();
    state.serverCalls = 0;
    state.heldCalls = 0;
    state.serverError = null;
    state.wifiCalls = 0;
  });

  it('offline: never asks for the venue WiFi and finishes loading', async () => {
    state.online = false;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useArmbandLabelData('show-1'), {
      wrapper: wrapperFor(client),
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.usingDeviceCopy).toBe(true);
    expect(result.current.wifiNetwork).toBeNull();
    expect(state.wifiCalls).toBe(0);
  });

  it('loses the connection while the venue WiFi read is in flight: loading clears', async () => {
    state.online = true;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result, rerender } = renderHook(() => useArmbandLabelData('show-1'), {
      wrapper: wrapperFor(client),
    });
    // Online, the hanging WiFi read keeps the labels loading.
    await waitFor(() => expect(state.wifiCalls).toBe(1));
    expect(result.current.isLoading).toBe(true);
    state.online = false;
    rerender();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.usingDeviceCopy).toBe(true);
  });
});
