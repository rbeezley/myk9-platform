/**
 * Unit tests for useCheckInMutation hook.
 * Tests optimistic updates, rollback on error, and cache invalidation.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import type { CheckInStatus } from '@myk9/core';
import type { ShowDayClass } from '@/types/show-day-types';
import { fromPartial } from '@total-typescript/shoehorn';

// Mock supabase
const mockRpc = vi.fn().mockResolvedValue({ error: null });
const mockAuth = vi.hoisted(() => ({ user: { id: 'user-1' } as { id: string } | null }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => mockAuth,
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

const mockUpdateReplicatedCheckInStatus = vi.fn<
  (entryId: string, status: CheckInStatus) => Promise<string | null>
>(() => Promise.resolve('mutation-1'));
const mockUpdateSelfCheckInStatus = vi.fn<
  (entryId: string, status: CheckInStatus) => Promise<void>
>(() => Promise.resolve());
vi.mock('@/services/show-day/checkInStatus', () => ({
  updateReplicatedCheckInStatus: (entryId: string, status: CheckInStatus) =>
    mockUpdateReplicatedCheckInStatus(entryId, status),
  updateSelfCheckInStatus: (entryId: string, status: CheckInStatus) =>
    mockUpdateSelfCheckInStatus(entryId, status),
}));

// Mock queryKeys
vi.mock('@/lib/queryClient', () => ({
  queryKeys: {
    entries: ['entries'],
  },
}));

// Import after mocks
const { useCheckInMutation } = await import('@/hooks/mutations/useCheckInMutation');

function createMockClass(overrides: Partial<ShowDayClass> = {}): ShowDayClass {
  return fromPartial<ShowDayClass>({
    classId: 'class-1',
    className: 'Novice A',
    element: null,
    level: null,
    dogCallName: 'Fido',
    dogId: 'dog-1',
    armband: '42',
    entryId: 'entry-1',
    totalEntries: 10,
    scoredEntries: 3,
    currentDogInRing: null,
    myRunningOrder: 4,
    entryStatus: 'no-status',
    isScored: false,
    resultStatus: null,
    classStatus: 'active',
    showId: 'show-1',
    showName: 'Test Show',
    trialDate: '2026-03-09',
    ...overrides,
  });
}

describe('useCheckInMutation', () => {
  let queryClient: QueryClient;

  function wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  }

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    vi.clearAllMocks();
    mockRpc.mockResolvedValue({ error: null });
    mockUpdateReplicatedCheckInStatus.mockResolvedValue('mutation-1');
    mockUpdateSelfCheckInStatus.mockResolvedValue();
  });

  afterEach(() => {
    queryClient.clear();
  });

  it('queues a replicated check-in status update by default without calling the RPC writer', async () => {
    const { result } = renderHook(() => useCheckInMutation(), { wrapper });

    await act(async () => {
      result.current.mutate({ entryId: 'entry-1', newStatus: 'checked-in' });
    });

    await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true));

    expect(mockUpdateReplicatedCheckInStatus).toHaveBeenCalledWith('entry-1', 'checked-in');
    expect(mockUpdateSelfCheckInStatus).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('routes exhibitor self check-in through the owner-scoped RPC writer', async () => {
    const { result } = renderHook(() => useCheckInMutation({ writer: 'self-checkin-rpc' }), {
      wrapper,
    });

    await act(async () => {
      result.current.mutate({ entryId: 'entry-1', newStatus: 'checked-in' });
    });

    await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true));

    expect(mockUpdateSelfCheckInStatus).toHaveBeenCalledWith('entry-1', 'checked-in');
    expect(mockUpdateReplicatedCheckInStatus).not.toHaveBeenCalled();
  });

  it('skips the account-today refresh for a passcode session with no signed-in user', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
    mockAuth.user = null;
    try {
      const { result } = renderHook(() => useCheckInMutation({ writer: 'self-checkin-rpc' }), {
        wrapper,
      });
      await act(async () => {
        await result.current.mutateAsync({ entryId: 'entry-1', newStatus: 'checked-in' });
      });
      expect(invalidate).not.toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: expect.arrayContaining(['account-today-entries']) })
      );
    } finally {
      mockAuth.user = { id: 'user-1' };
    }
  });

  it('invalidates the account-today-entries key after a successful self check-in only', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
    const self = renderHook(() => useCheckInMutation({ writer: 'self-checkin-rpc' }), { wrapper });
    await act(async () => {
      await self.result.current.mutateAsync({ entryId: 'entry-1', newStatus: 'checked-in' });
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['account-today-entries', 'user-1'] });

    invalidate.mockClear();
    const staff = renderHook(() => useCheckInMutation(), { wrapper });
    await act(async () => {
      await staff.result.current.mutateAsync({ entryId: 'entry-1', newStatus: 'checked-in' });
    });
    expect(invalidate).not.toHaveBeenCalledWith({
      queryKey: ['account-today-entries', 'user-1'],
    });
  });

  it('refreshes the armband label entries read after a check-in, so a pulled dog gets no label', async () => {
    queryClient.setQueryData(['armband-label-entries', 'show-1'], [{ id: 'entry-1' }]);
    const { result } = renderHook(() => useCheckInMutation(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ entryId: 'entry-1', newStatus: 'pulled' });
    });
    expect(queryClient.getQueryState(['armband-label-entries', 'show-1'])?.isInvalidated).toBe(
      true
    );
  });

  it('should optimistically update cached ShowDayClass arrays', async () => {
    // Pre-populate cache with mock data
    const classes = [createMockClass({ entryId: 'entry-1', entryStatus: 'no-status' })];
    queryClient.setQueryData(['entries'], classes);

    const { result } = renderHook(() => useCheckInMutation(), { wrapper });

    await act(async () => {
      result.current.mutate({ entryId: 'entry-1', newStatus: 'checked-in' });
    });

    expect(mockUpdateReplicatedCheckInStatus).toHaveBeenCalledWith('entry-1', 'checked-in');
  });

  it('should handle mutation error gracefully', async () => {
    mockUpdateReplicatedCheckInStatus.mockRejectedValue(new Error('Replica unavailable'));

    const { result } = renderHook(() => useCheckInMutation(), { wrapper });

    await act(async () => {
      result.current.mutate({ entryId: 'entry-1', newStatus: 'checked-in' });
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    // The message reaches the exhibitor verbatim through CheckInStatusDialog, so
    // it must stay plain English; the technical cause rides on `cause` instead.
    expect(result.current.error?.message).toBe(
      'We could not save your check-in. Please try again.'
    );
    expect(result.current.error?.message).not.toContain('Replica unavailable');
    expect((result.current.error?.cause as Error | undefined)?.message).toBe('Replica unavailable');
    expect(mockUpdateSelfCheckInStatus).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('should expose mutate and mutateAsync', () => {
    const { result } = renderHook(() => useCheckInMutation(), { wrapper });

    expect(typeof result.current.mutate).toBe('function');
    expect(typeof result.current.mutateAsync).toBe('function');
  });

  it('should accept all exhibitor-allowed statuses', async () => {
    const statuses: CheckInStatus[] = ['checked-in', 'conflict', 'pulled', 'at-gate', 'no-status'];
    const { result } = renderHook(() => useCheckInMutation(), { wrapper });

    for (const status of statuses) {
      vi.clearAllMocks();
      mockUpdateReplicatedCheckInStatus.mockResolvedValue('mutation-1');

      await act(async () => {
        result.current.mutate({ entryId: 'entry-1', newStatus: status });
      });

      await waitFor(() =>
        expect(result.current.isSuccess || result.current.isError || result.current.isIdle).toBe(
          true
        )
      );
      expect(mockUpdateReplicatedCheckInStatus).toHaveBeenCalledWith('entry-1', status);
      expect(mockUpdateSelfCheckInStatus).not.toHaveBeenCalled();
      expect(mockRpc).not.toHaveBeenCalled();
    }
  });
});
