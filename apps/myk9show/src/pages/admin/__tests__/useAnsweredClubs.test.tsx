import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor, createTestQueryClient } from '@/test/utils/testUtils';
import { useAnsweredClubs } from '../useAnsweredClubs';

const mocks = vi.hoisted(() => ({ fetchAnswered: vi.fn() }));

vi.mock('@/services/database/club-access-requests', () => ({
  getAnsweredClubAccessRequests: () => mocks.fetchAnswered(),
}));

const request = {
  id: 'r1',
  requesterName: 'Pat Lee',
  requesterEmail: 'pat@example.com',
  requestedClubName: 'Heartland Dog Club',
  status: 'approved' as const,
  createdAt: '2026-11-20T00:00:00Z',
  reviewedAt: '2026-11-21T00:00:00Z',
  reviewerName: 'Sam Ng',
  reviewNote: null,
};

function wrapper() {
  const client = createTestQueryClient();
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('useAnsweredClubs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchAnswered.mockResolvedValue([request]);
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('does not fetch while disabled and is not pending', () => {
    const { result } = renderHook(() => useAnsweredClubs(false), { wrapper: wrapper() });

    expect(mocks.fetchAnswered).not.toHaveBeenCalled();
    expect(result.current.isPending).toBe(false);
    expect(result.current.isOffline).toBe(false);
    expect(result.current.rows).toEqual([]);
  });

  it('reports offline when enabled, paused and nothing is cached', async () => {
    onlineManager.setOnline(false);

    const { result } = renderHook(() => useAnsweredClubs(true), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.isOffline).toBe(true));
    expect(result.current.isPending).toBe(true);
    expect(mocks.fetchAnswered).not.toHaveBeenCalled();
  });

  it('turns a resolved fetch into rows', async () => {
    const { result } = renderHook(() => useAnsweredClubs(true), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.rows[0]).toMatchObject({
      key: 'r1',
      clubName: 'Heartland Dog Club',
      answer: 'Approved',
      answeredBy: 'Sam Ng',
    });
    expect(result.current.isPending).toBe(false);
    expect(result.current.isOffline).toBe(false);
    expect(result.current.isError).toBe(false);
  });

  it('refresh refetches and isRefreshing is true while it runs', async () => {
    const { result } = renderHook(() => useAnsweredClubs(true), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.isRefreshing).toBe(false);
    expect(mocks.fetchAnswered).toHaveBeenCalledTimes(1);

    let release: (value: unknown[]) => void = () => undefined;
    mocks.fetchAnswered.mockReturnValue(
      new Promise<unknown[]>(resolve => {
        release = resolve;
      })
    );
    let refreshing: Promise<void> = Promise.resolve();
    act(() => {
      refreshing = result.current.refresh();
    });

    await waitFor(() => expect(result.current.isRefreshing).toBe(true));
    expect(mocks.fetchAnswered).toHaveBeenCalledTimes(2);

    await act(async () => {
      release([request, { ...request, id: 'r2' }]);
      await refreshing;
    });
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(result.current.isRefreshing).toBe(false);
  });
});
