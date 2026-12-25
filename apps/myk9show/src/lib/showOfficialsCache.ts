import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from './queryClient';

/**
 * MYK9-3513: run after any write of a show's officials. The report reads are reset, not
 * invalidated: an invalidated read still hands out the old Chair while it refetches, and a
 * form printed in that moment (or offline) would carry it.
 */
export function refreshShowOfficials(queryClient: QueryClient, showId: string): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.showOfficials(showId) }),
    queryClient.resetQueries({ queryKey: queryKeys.showOfficialReports(showId) }),
  ]);
}
