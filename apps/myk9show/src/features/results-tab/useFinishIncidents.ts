import { useQuery } from '@tanstack/react-query';

import { summarizeShowIncidents } from '@/features/show-workbench/showIncidents';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isQueryCurrent } from '@/lib/queryIsCurrent';
import {
  listShowIncidentCloseout,
  showIncidentCloseoutQueryKey,
} from '@/services/database/show-incidents';

/**
 * The incident log for the Finish list (MYK9-3591), from the close step's own read. The log is
 * online-only, so a read that is not current says so rather than counting nothing.
 */
export function useFinishIncidents(showId: string) {
  const online = useIsOnline();
  const query = useQuery({
    queryKey: showIncidentCloseoutQueryKey(showId),
    queryFn: () => listShowIncidentCloseout(showId),
    enabled: Boolean(showId),
    // A stable summary, so the list is rebuilt only when the log changes.
    select: summarizeShowIncidents,
  });
  if (isQueryCurrent(query, online) && query.data) {
    return { status: 'read' as const, summary: query.data };
  }
  return {
    status: query.isLoading && online ? ('loading' as const) : ('unavailable' as const),
    summary: null,
  };
}
