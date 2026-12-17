import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { markServerUnreachable, resetServerReachabilityForTests } from '@/lib/serverReachability';
import { useReconcileLocalPlacements } from './useReconcileLocalPlacements';

vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    pendingClassesForShow: async () => ({ all: false, classIds: new Set<string>() }),
    whenShowSyncSettles: async () => undefined,
    sync: async () => ({ success: true }),
    getEntriesByClass: async () => [],
  },
}));
vi.mock('@/features/results-tab/useClassUnsyncedScores', () => ({
  classHasUnsyncedReplicaScores: async () => false,
}));
vi.mock('./placementOwner', () => ({ currentAuthUserId: async () => 'auth-me' }));

describe('useReconcileLocalPlacements uplink changes (MYK9-3162)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetServerReachabilityForTests();
  });
  afterEach(() => {
    resetServerReachabilityForTests();
  });

  it('tells the cached placement readers when the uplink dies, so screens already open recalculate', () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    renderHook(() => useReconcileLocalPlacements('show-1', true), { wrapper });
    expect(invalidate).not.toHaveBeenCalled();

    markServerUnreachable();

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['reports', 'show-1'] });
  });

  it('refreshes the cached readers on mount when the uplink is already down', () => {
    markServerUnreachable();
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    renderHook(() => useReconcileLocalPlacements('show-1', true), { wrapper });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['reports', 'show-1'] });
  });
});
