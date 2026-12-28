import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';

const NONE: readonly string[] = [];
const storageKey = (personId: string) => `myk9.member-clubs.${personId}`;

/** The last answer kept on this device, so a member still finds the show offline. */
function readSaved(personId: string | null | undefined): readonly string[] {
  if (!personId) return NONE;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(personId)) ?? '[]');
    return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : NONE;
  } catch {
    return NONE;
  }
}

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
      const ids = (rows ?? []).map(row => row.club_id);
      try {
        localStorage.setItem(storageKey(personId as string), JSON.stringify(ids));
      } catch {
        // Storage full or blocked: the answer still serves this visit.
      }
      return ids;
    },
    enabled: !!personId,
    staleTime: 5 * 60_000,
  });
  const saved = useMemo(() => readSaved(personId), [personId]);
  return data ?? saved;
}
