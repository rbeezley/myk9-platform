import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';

const NONE: readonly string[] = [];

/**
 * Which clubs are practice clubs, asked only while a listed show cannot say for itself because
 * its saved club row is not on this device yet (MYK9-3675). Offline or failed, `isLoading` is
 * false and the list is shown as saved.
 */
export function usePracticeClubIds(enabled: boolean): {
  ids: readonly string[];
  isLoading: boolean;
} {
  const { data, isLoading } = useQuery({
    queryKey: ['practice-club-ids'],
    queryFn: async () => {
      const { data: rows, error } = await supabase.from('clubs').select('id').eq('is_demo', true);
      if (error) throw error;
      return (rows ?? []).map(row => row.id);
    },
    enabled,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  return { ids: data ?? NONE, isLoading: enabled && isLoading };
}
