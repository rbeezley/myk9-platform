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

/** A fresh read, for the moment of submitting: never trust a cached value to decide who is charged. */
const phaseKey = (showId: string) => `myk9.showEntryPhase.${showId}`;

/** What this device last learned about the show: the desk can still refuse a draw show while offline. */
export function lastKnownShowPhase(showId: string): ShowEntryMethod | null {
  try {
    const value = window.localStorage.getItem(phaseKey(showId));
    return value === 'random_draw' || value === 'first_received' ? value : null;
  } catch {
    return null;
  }
}

/** Called when a secretary changes the method or the draw runs, so this device's desk never lags the server. */
export function rememberShowPhase(showId: string, phase: ShowEntryMethod): void {
  try {
    window.localStorage.setItem(phaseKey(showId), phase);
  } catch {
    // Storage full or blocked: the live read still decides when online.
  }
}

export async function fetchShowEntryMethod(showId: string): Promise<ShowEntryMethod> {
  // The phase, not the setting: a draw show behaves as first-received once its draw has run.
  const { data, error } = await supabase.rpc('show_entry_phase', { p_show_id: showId });
  if (error) throw error;
  const phase = data === 'random_draw' ? 'random_draw' : 'first_received';
  rememberShowPhase(showId, phase);
  return phase;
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
