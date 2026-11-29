import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import {
  clubNeedsByClub,
  type ClubNeed,
  type ClubReadinessRow,
} from '@/components/clubs/browse/clubNeeds';

const NO_NEEDS: Map<string, ClubNeed[]> = new Map();

/**
 * What each club still needs, for the site admin's Clubs list (MYK9-2514). One online-only RPC
 * covers the whole list (CLAUDE.md allows an RPC here). A failure or no connection quietly
 * yields an empty map, so the list renders as it always did, with no toast.
 */
export function useClubReadiness(enabled: boolean): Map<string, ClubNeed[]> {
  const { data } = useQuery({
    queryKey: ['admin-club-readiness'],
    enabled,
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<Map<string, ClubNeed[]>> => {
      const { data: rows, error } = await supabase.rpc('admin_club_readiness');
      if (error) throw error;
      return clubNeedsByClub((rows ?? []) as ClubReadinessRow[]);
    },
  });
  return enabled && data ? data : NO_NEEDS;
}
