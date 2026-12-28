import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { judgeDayCapacityKey } from './useJudgeDayCapacity';

/**
 * Entry spots left in each trial that has its own limit (MYK9-3672), as the server counts them:
 * EVERY account's held spots are taken, so a spot shown open is one an offer can use. `null` while
 * there is no current answer (unread, failed, offline), which is never "open".
 *
 * Prefixed by the judge-day capacity key, so whatever refreshes those figures refreshes these.
 * Read only when `hasLimits`: most shows have none.
 */
export function useTrialCapacity(
  showId: string | undefined,
  hasLimits: boolean,
  isOnline: boolean
): ReadonlyMap<string, number> | null {
  const query = useQuery({
    queryKey: [...judgeDayCapacityKey(showId), 'trials'] as const,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_show_trial_capacity_for_manager', {
        p_show_id: showId!,
      });
      if (error) throw new Error(error.message);
      return (data ?? []).map(row => [row.trial_id, row.trial_remaining] as const);
    },
    enabled: Boolean(showId) && hasLimits,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const current =
    hasLimits && isOnline && !query.isError && query.fetchStatus !== 'paused' ? query.data : null;
  return useMemo(() => (current ? new Map(current) : null), [current]);
}
