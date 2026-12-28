import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';

const NONE: readonly string[] = [];

/**
 * The clubs this person is an active member of. A roster row carries no role grant, so the
 * sign-in scopes do not list it. Read only when a practice show is in a list (MYK9-3675).
 */
export function useMyMemberClubIds(personId: string | null | undefined): readonly string[] {
  const { data } = useQuery({
    queryKey: ['my-member-club-ids', personId],
    queryFn: async () => {
      const { data: rows, error } = await supabase
        .from('club_members')
        .select('club_id')
        .eq('person_id', personId as string)
        .eq('membership_status', 'active');
      if (error) throw error;
      return (rows ?? []).map(row => row.club_id);
    },
    enabled: !!personId,
    staleTime: 5 * 60_000,
  });
  return data ?? NONE;
}
