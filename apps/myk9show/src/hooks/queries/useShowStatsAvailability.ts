import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { queryKeys, cacheStrategies } from '@/lib/queryClient';

export interface ShowStatsAvailability {
  /** The viewer can see at least one entry of the show. */
  hasEntries: boolean;
  /** The viewer can see at least one scored result: the Show Stats tab is offered. */
  hasScoredEntries: boolean;
}

/**
 * MYK9-3456: the Results tab needs two yes/no answers, so it asks for one row each, not every entry.
 * The view is what knows which results this viewer may see (release and privacy rules);
 * `classes.scored_count` counts withheld runs too, so it cannot decide the tab.
 */
async function fetchAvailability(showId: string): Promise<ShowStatsAvailability> {
  // Any row first: a viewer with no rows would otherwise pay two passes over the whole show.
  const any = await supabase
    .from('view_authenticated_entry_results')
    .select('id')
    .eq('show_id', showId)
    .limit(1);
  if (any.error) throw any.error;
  if (!any.data?.length) return { hasEntries: false, hasScoredEntries: false };

  const scored = await supabase
    .from('view_authenticated_entry_results')
    .select('id')
    .eq('show_id', showId)
    // is_scored is a stored column, so an unscored show is answered without computing any result.
    .eq('is_scored', true)
    .not('result_text', 'is', null)
    .limit(1);
  if (scored.error) throw scored.error;
  return { hasEntries: true, hasScoredEntries: !!scored.data?.length };
}

export function useShowStatsAvailability(showId: string | undefined) {
  return useQuery({
    // Under the showStats key, so whatever refreshes the stats refreshes this too.
    queryKey: [...queryKeys.showStats(showId || ''), 'availability'] as const,
    queryFn: () => fetchAvailability(showId!),
    enabled: !!showId,
    ...cacheStrategies.moderate,
  });
}
