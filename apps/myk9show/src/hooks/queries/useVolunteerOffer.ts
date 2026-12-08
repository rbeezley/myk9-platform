import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { queryKeys } from '@/lib/queryClient';

/**
 * MYK9-2331: where the signed-in person stands on volunteering at a show.
 * `offered` they offered and can take it back; `listed` the secretary added them (hers to
 * remove); `none` neither. Online-only: the answer is the server's, never a cached guess.
 */
export type VolunteerOfferStatus = 'none' | 'offered' | 'listed';

export const VOLUNTEER_OFFER_COPY = {
  offerFailed: "We couldn't send your offer. Try again.",
  withdrawFailed: "We couldn't take back your offer. Try again.",
  hasJobs:
    'The secretary has already given you a job at this show. Ask them to take you off the list.',
} as const;

const offerKey = (showId: string) => [...queryKeys.volunteers(showId), 'my-offer'] as const;

export function useVolunteerOfferStatus(showId: string, enabled: boolean) {
  return useQuery({
    queryKey: offerKey(showId),
    enabled,
    networkMode: 'always',
    retry: false,
    queryFn: async (): Promise<VolunteerOfferStatus> => {
      const { data, error } = await supabase.rpc('volunteer_offer_status', { p_show_id: showId });
      if (error) throw error;
      return data === 'offered' || data === 'listed' ? data : 'none';
    },
  });
}

/** The database refuses a take-back once the secretary has given the person a job. */
export function isOfferHasJobsError(error: unknown): boolean {
  return (error as { hint?: string } | null)?.hint === 'volunteer_offer_has_jobs';
}

export function useVolunteerOfferActions(showId: string) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.volunteers(showId) });
  };
  const offer = useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      const { error } = await supabase.rpc('offer_to_volunteer', { p_show_id: showId });
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  const withdraw = useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      const { error } = await supabase.rpc('withdraw_volunteer_offer', { p_show_id: showId });
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  return { offer, withdraw };
}
