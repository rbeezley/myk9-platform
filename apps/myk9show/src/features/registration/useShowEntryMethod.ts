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
import {
  entryPhaseFromFacts,
  type ShowEntryDrawFacts,
} from '@/services/replication/showEntryDrawPhase';

export type ShowEntryMethod = 'first_received' | 'random_draw';

export const showEntryMethodKey = (showId: string) => ['show-entry-method', showId] as const;

/** What this device last learned from the server about the show (a confirmed read, method save or draw). */
const phaseKey = (showId: string) => `myk9.showEntryPhase.${showId}`;

function lastConfirmedShowPhase(showId: string): ShowEntryMethod | null {
  try {
    const value = window.localStorage.getItem(phaseKey(showId));
    return value === 'random_draw' || value === 'first_received' ? value : null;
  } catch {
    return null;
  }
}

/** Called on every confirmed server answer, so this device's desk never lags what it was told. */
export function rememberShowPhase(showId: string, phase: ShowEntryMethod): void {
  try {
    window.localStorage.setItem(phaseKey(showId), phase);
  } catch {
    // Storage full or blocked: the replicated show row still answers offline.
  }
}

/**
 * MYK9-3072: the phase an offline desk goes by, from two sources. The replicated show row reaches
 * every staff device; this device's own last confirmed answer covers the time before its copy of
 * the row catches up. Either saying "before the draw" refuses, unless the replicated row records
 * that the draw has run: a draw runs once and never un-runs, so that record outranks an older
 * answer. `null` when neither source knows the show.
 */
export async function offlineShowPhase(showId: string): Promise<ShowEntryMethod | null> {
  let replica: ShowEntryDrawFacts | null = null;
  try {
    replica = await replicatedShowsTable.getShowById(showId);
  } catch {
    replica = null;
  }
  if (replica?.entryMethod === 'random_draw' && replica.entryDrawRanAt) return 'first_received';
  const fromReplica = replica ? entryPhaseFromFacts(replica) : null;
  const fromDevice = lastConfirmedShowPhase(showId);
  if (fromReplica === 'random_draw' || fromDevice === 'random_draw') return 'random_draw';
  return fromReplica ?? fromDevice;
}

/**
 * Called when a secretary changes the method or runs the draw: refresh this device's copy of the
 * show now rather than at the next sync. Best effort; a failed pull leaves the next sync to do it.
 */
export function refreshReplicatedShowPhase(showId: string, phase: ShowEntryMethod): void {
  rememberShowPhase(showId, phase);
  replicatedShowsTable.pullShowById(showId).catch(() => undefined);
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
