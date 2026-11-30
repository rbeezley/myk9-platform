/**
 * The open refund queue as a set of request ids, for the alert lists. Reads the
 * same query PR 1's "Waiting for you" block reads (no second fetch). Null when
 * the queue was never read (loading, error, offline), which is unknown, not empty.
 */
import { useMemo } from 'react';
import { useOnlineStatus } from '@/lib/networkUtils';
import { refundQueueState } from './refundRequestNames';
import { useRefundRequests } from './useRefundRequests';
import type { OpenRefundIds } from './alertDestination';

export function useOpenRefundIds(): OpenRefundIds {
  const query = useRefundRequests();
  const online = useOnlineStatus();
  const { data, error, fetchStatus } = query;
  return useMemo(() => {
    const state = refundQueueState({ data, error, fetchStatus }, online);
    return state.kind === 'ready' ? new Set(state.requests.map(request => request.id)) : null;
  }, [data, error, fetchStatus, online]);
}
