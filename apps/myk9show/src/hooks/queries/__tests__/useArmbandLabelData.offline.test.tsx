/**
 * MYK9-3138: with no internet the armband labels are built from this device's copy of the show,
 * with a plain line saying so. Online, the server read is the only source and a failed read
 * still refuses to print.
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
vi.mock('../useShowVenueWifi', () => ({
  useShowVenueWifi: () => ({ data: null, isLoading: false }),
}));

import { useArmbandLabelData } from '../useArmbandLabelData';

function wrapperFor(isOnline: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <NetworkStatusTestProvider value={{ isOnline, quality: null }}>
          {children}
        </NetworkStatusTestProvider>
      </QueryClientProvider>
    );
  };
}

describe('useArmbandLabelData with no internet (MYK9-3138)', () => {
  beforeEach(() => {
    state.deviceRows = [
      {
        id: 'late',
        dog_id: 'd9',
        armband: 205,
        is_day_of_show: true,
        entry_status: 'confirmed',
        check_in_status: 'checked-in',
        handler: 'Pat Late',
        dog: { call_name: 'Late', owner: null, registrations: [] },
        class: { id: 'c1', trial: { id: 't1', date: '2026-12-20', registry_id: null } },
      },
    ];
    state.deviceError = null;
    state.deviceRead.mockClear();
    state.serverCalls = 0;
    state.heldCalls = 0;
    state.serverError = null;
  });

  it('builds labels from the device copy, including a late entry, and never asks the server', async () => {
    const { result } = renderHook(() => useArmbandLabelData('show-1'), {
      wrapper: wrapperFor(false),
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(
      result.current.entries.map(e => [e.armband, e.callName, e.handler, e.isDayOfShow])
    ).toEqual([[205, 'Late', 'Pat Late', true]]);
    expect(result.current.usingDeviceCopy).toBe(true);
    expect(result.current.isError).toBe(false);
    expect(state.deviceRead).toHaveBeenCalledWith('show-1');
    expect(state.serverCalls).toBe(0);
    // The held-entry lookup is a server read too; offline the replica's holds apply instead.
    expect(state.heldCalls).toBe(0);
  });

  it('refuses when this device has no saved copy of the show', async () => {
    state.deviceError = new Error('no copy');
    const { result } = renderHook(() => useArmbandLabelData('show-1'), {
      wrapper: wrapperFor(false),
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isError).toBe(true);
    expect(result.current.entries).toEqual([]);
    expect(result.current.usingDeviceCopy).toBe(false);
  });

  it('online: reads the server, never the device copy, and a failed read still refuses', async () => {
    state.serverError = { message: 'boom' };
    const { result } = renderHook(() => useArmbandLabelData('show-1'), {
      wrapper: wrapperFor(true),
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false), { timeout: 5000 });
    expect(result.current.isError).toBe(true);
    expect(result.current.entries).toEqual([]);
    expect(result.current.usingDeviceCopy).toBe(false);
    expect(state.deviceRead).not.toHaveBeenCalled();
  });
});
