import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { RefundRequest } from './refundRequestsPresentation';

const { queryState, online } = vi.hoisted(() => ({
  queryState: {} as {
    data: unknown;
    error: unknown;
    fetchStatus: string;
    dataUpdatedAt: number;
  },
  online: { value: true },
}));

vi.mock('./useRefundRequests', () => ({ useRefundRequests: () => queryState }));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: () => online.value }));

import { useOpenRefundIds } from './useOpenRefundIds';

const request = (id: string) => ({ id }) as RefundRequest;

describe('useOpenRefundIds', () => {
  beforeEach(() => {
    online.value = true;
    queryState.data = [request('rr-1'), request('rr-2')];
    queryState.error = null;
    queryState.fetchStatus = 'idle';
    queryState.dataUpdatedAt = 1_000;
  });

  it('carries the ids and the time the queue was read', () => {
    const { result } = renderHook(() => useOpenRefundIds());
    expect(result.current?.readAt).toBe(1_000);
    expect([...(result.current?.ids ?? [])]).toEqual(['rr-1', 'rr-2']);
  });

  it('is unknown (null) while the queue has not been read', () => {
    queryState.data = undefined;
    const { result } = renderHook(() => useOpenRefundIds());
    expect(result.current).toBeNull();
  });

  it('is unknown (null) when the cached queue is stale after a failed refetch', () => {
    queryState.error = new Error('boom');
    const { result } = renderHook(() => useOpenRefundIds());
    expect(result.current).toBeNull();
  });

  it('is unknown (null) when offline, whatever is cached', () => {
    online.value = false;
    const { result } = renderHook(() => useOpenRefundIds());
    expect(result.current).toBeNull();
  });
});
