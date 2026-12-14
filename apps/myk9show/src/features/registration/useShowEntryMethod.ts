/**
 * MYK9-3045: how the show accepts entries, read for the exhibitor's wizard.
 *
 * An online read, like the other checkout-adjacent reads: an exhibitor cannot pay or file a draw
 * request offline either. Until it resolves (or if it fails) the show is treated as first-received,
 * the default for every show.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export type ShowEntryMethod = 'first_received' | 'random_draw';

export const showEntryMethodKey = (showId: string) => ['show-entry-method', showId] as const;

export function useShowEntryMethod(showId: string | undefined, enabled = true): ShowEntryMethod {
  const { data } = useQuery({
    queryKey: showEntryMethodKey(showId ?? ''),
    enabled: enabled && !!showId,
    staleTime: 60_000,
    queryFn: async (): Promise<ShowEntryMethod> => {
      const { data: row, error } = await supabase
        .from('shows')
        .select('entry_method')
        .eq('id', showId as string)
        .single();
      if (error) throw error;
      return row.entry_method === 'random_draw' ? 'random_draw' : 'first_received';
    },
  });
  return data ?? 'first_received';
}
