import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';

const NONE: readonly string[] = [];
const STORAGE_KEY = 'myk9.practice-clubs';

function readSaved(): readonly string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : NONE;
  } catch {
    return NONE;
  }
}

/**
 * The practice clubs, for a show saved before shows downloaded the flag (MYK9-3679). Read only
 * while such a show is in a list, so it does not wait for the full show download to succeed.
 */
export function usePracticeClubIds(enabled: boolean): readonly string[] {
  const { data } = useQuery({
    queryKey: ['practice-club-ids'],
    queryFn: async () => {
      const { data: rows, error } = await supabase.from('clubs').select('id').eq('is_demo', true);
      if (error) throw error;
      const ids = (rows ?? []).map(row => row.id);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
      } catch {
        // Storage full or blocked: the answer still serves this visit.
      }
      return ids;
    },
    enabled,
    staleTime: 5 * 60_000,
  });
  const saved = useMemo(() => (enabled ? readSaved() : NONE), [enabled]);
  return data ?? saved;
}
