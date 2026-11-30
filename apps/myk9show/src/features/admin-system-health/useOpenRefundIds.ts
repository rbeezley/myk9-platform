/**
 * The open refund queue as a set of request ids, for the alert lists. Reads the
 * same query PR 1's "Waiting for you" block reads (no second fetch). Null when
 * the queue is unknown (loading, error, offline, or a cached read that could
 * not be refreshed), which is not empty and must hide nothing. Carries the read
 * time so a newer alert is not mistaken for one whose request is gone.
 */
import { useMemo } from 'react';
import { useOnlineStatus } from '@/lib/networkUtils';
import { refundQueueState } from './refundRequestNames';
import { useRefundRequests } from './useRefundRequests';
import type { OpenRefundIds } from './alertDestination';

export function useOpenRefundIds(): OpenRefundIds {
  const query = useRefundRequests();
  const online = useOnlineStatus();
  const { data, error, fetchStatus, dataUpdatedAt } = query;
  return useMemo(() => {
    const state = refundQueueState({ data, error, fetchStatus }, online);
    if (state.kind !== 'ready' || state.stale !== null) return null;
    return { ids: new Set(state.requests.map(request => request.id)), readAt: dataUpdatedAt };
  }, [data, error, fetchStatus, online, dataUpdatedAt]);
}
