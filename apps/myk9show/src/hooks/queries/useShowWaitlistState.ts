import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { judgeDayCapacityKey } from './useJudgeDayCapacity';

/** The show's waitlist, as the server gate (`show_waitlist_state`) reads it. */
export interface ShowWaitlistState {
  state: 'open' | 'full' | 'closed';
  /** The show's size limit; null = no limit. */
  limit: number | null;
  /** Waiting and offered dogs across the show's live classes: what the limit counts. */
  taken: number;
}

/**
 * Prefixed by the judge-day capacity key, so every writer that refreshes the judge-day cards
 * (settings saved, offer made) refreshes this too. Nothing here polls.
 */
export const showWaitlistStateKey = (showId: string | undefined) =>
  [...judgeDayCapacityKey(showId), 'waitlist-state'] as const;

/**
 * MYK9-3077: the secretary's read of the same answer the server gives an exhibitor who asks to
 * join a full class's waitlist. One answer per show: the limit counts the whole show, not a class
 * or a judge-day. Online-only; unread (offline, failed, no access) is `null`, never "open".
 */
export function useShowWaitlistState(showId: string | undefined) {
  const query = useQuery({
    queryKey: showWaitlistStateKey(showId),
    queryFn: async (): Promise<ShowWaitlistState | null> => {
      const { data, error } = await supabase.rpc('get_show_waitlist_state_for_manager', {
        p_show_id: showId!,
      });
      if (error) throw new Error(error.message);
      const row = data?.[0];
      if (!row) return null;
      if (
        row.waitlist_state !== 'open' &&
        row.waitlist_state !== 'full' &&
        row.waitlist_state !== 'closed'
      ) {
        return null;
      }
      return { state: row.waitlist_state, limit: row.waitlist_limit, taken: row.waitlist_taken };
    },
    enabled: !!showId,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });
  return { waitlistState: query.data ?? null };
}
