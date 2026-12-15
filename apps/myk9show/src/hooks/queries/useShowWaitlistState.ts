import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { judgeDayCapacityKey } from './useJudgeDayCapacity';

const MAX_TIMER_MS = 2 ** 31 - 1;

/** The show's waitlist, as the server gate (`show_waitlist_state`) reads it. */
export interface ShowWaitlistState {
  state: 'open' | 'full' | 'closed';
  /** The show's size limit; null = no limit. */
  limit: number | null;
  /** Waiting and offered dogs across the show's live classes: what the limit counts. */
  taken: number;
  /** When the waitlist closes (the gate's own moment); null = no closing time. */
  closesAt: string | null;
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
      return {
        state: row.waitlist_state,
        limit: row.waitlist_limit,
        taken: row.waitlist_taken,
        closesAt: row.waitlist_closes_at,
      };
    },
    enabled: !!showId,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });
  const data = query.data ?? null;
  // Open and full both turn into closed at the deadline (closed outranks full).
  const closesAt = data?.state !== 'closed' ? (data?.closesAt ?? null) : null;
  const refetch = query.refetch;
  // The page can stay open across the closing moment: read again when it passes (one timer, no polling).
  useEffect(() => {
    if (!closesAt) return;
    const wait = new Date(closesAt).getTime() - Date.now();
    if (!Number.isFinite(wait) || wait <= 0 || wait > MAX_TIMER_MS) return;
    const timer = setTimeout(() => void refetch(), wait + 1000);
    return () => clearTimeout(timer);
  }, [closesAt, refetch]);

  // A failed or parked refresh keeps the last answer in the cache; that is not a current answer.
  const current = query.isError || query.fetchStatus === 'paused' ? null : data;
  return { waitlistState: current };
}
