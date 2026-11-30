import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getAnsweredClubAccessRequests } from '@/services/database/club-access-requests';
import { buildAnsweredClubRows, type AnsweredClubRow } from './answeredClubRows';

/** Same prefix as the waiting reads, so an Approve or Decline refresh can reach it. */
export const ANSWERED_REQUESTS_KEY = ['club-access-requests', 'answered'] as const;

export interface AnsweredClubs {
  rows: AnsweredClubRow[];
  isPending: boolean;
  isOffline: boolean;
  isError: boolean;
  /** True while the answered read is in flight, a refresh included. */
  isRefreshing: boolean;
  refresh: () => Promise<void>;
}

/** MYK9-2530: the answered requests, fetched only while the Answered view is open. */
export function useAnsweredClubs(enabled: boolean): AnsweredClubs {
  const query = useQuery({
    queryKey: ANSWERED_REQUESTS_KEY,
    queryFn: getAnsweredClubAccessRequests,
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const { refetch } = query;
  const rows = useMemo(() => buildAnsweredClubRows(query.data ?? []), [query.data]);
  return {
    rows,
    isPending: enabled && query.isPending,
    isOffline: enabled && query.isPending && query.fetchStatus === 'paused',
    isError: query.isError,
    isRefreshing: query.isFetching,
    refresh: async () => {
      await refetch();
    },
  };
}
