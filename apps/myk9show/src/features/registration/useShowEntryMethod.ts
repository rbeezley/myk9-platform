/**
 * MYK9-3045: how the show accepts entries, read for the exhibitor's wizard.
 *
 * An online read, like the other checkout-adjacent reads: an exhibitor cannot pay or file a draw
 * request offline either. Until it resolves (or if it fails) the show is treated as first-received,
 * the default for every show.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { replicatedShowsTable } from '@/services/replication';
import { entryPhaseFromFacts } from '@/services/replication/showEntryDrawPhase';

export type ShowEntryMethod = 'first_received' | 'random_draw';

export const showEntryMethodKey = (showId: string) => ['show-entry-method', showId] as const;

/**
 * MYK9-3072: what the replicated show row says, for an offline desk on any device. `null` when this
 * device holds no copy of the show, or a copy read before the phase columns existed.
 */
export async function replicatedShowPhase(showId: string): Promise<ShowEntryMethod | null> {
  try {
    const show = await replicatedShowsTable.getShowById(showId);
    return show ? entryPhaseFromFacts(show) : null;
  } catch {
    return null;
  }
}

/**
 * Called when a secretary changes the method or runs the draw: refresh this device's copy of the
 * show now rather than at the next sync. Best effort; a failed pull leaves the next sync to do it.
 */
export function refreshReplicatedShowPhase(showId: string): void {
  replicatedShowsTable.pullShowById(showId).catch(() => undefined);
}

export async function fetchShowEntryMethod(showId: string): Promise<ShowEntryMethod> {
  // The phase, not the setting: a draw show behaves as first-received once its draw has run.
  const { data, error } = await supabase.rpc('show_entry_phase', { p_show_id: showId });
  if (error) throw error;
  return data === 'random_draw' ? 'random_draw' : 'first_received';
}

export function useShowEntryMethod(showId: string | undefined, enabled = true): ShowEntryMethod {
  const { data } = useQuery({
    queryKey: showEntryMethodKey(showId ?? ''),
    enabled: enabled && !!showId,
    staleTime: 60_000,
    queryFn: () => fetchShowEntryMethod(showId as string),
  });
  return data ?? 'first_received';
}
