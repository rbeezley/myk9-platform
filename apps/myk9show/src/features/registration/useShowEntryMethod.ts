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

/** What this device last learned from the server about the show, and when (ms since epoch). */
const phaseKey = (showId: string) => `myk9.showEntryPhase.${showId}`;

interface ConfirmedPhase {
  phase: ShowEntryMethod;
  at: number;
}

function lastConfirmedShowPhase(showId: string): ConfirmedPhase | null {
  try {
    const raw = window.localStorage.getItem(phaseKey(showId));
    if (raw === 'random_draw' || raw === 'first_received') return { phase: raw, at: 0 };
    const parsed = raw ? (JSON.parse(raw) as Partial<ConfirmedPhase>) : null;
    if (parsed && (parsed.phase === 'random_draw' || parsed.phase === 'first_received')) {
      return { phase: parsed.phase, at: typeof parsed.at === 'number' ? parsed.at : 0 };
    }
    return null;
  } catch {
    return null;
  }
}

/** Called on every fresh server answer (never a cached one), with the time it was confirmed. */
export function rememberShowPhase(showId: string, phase: ShowEntryMethod): void {
  try {
    window.localStorage.setItem(phaseKey(showId), JSON.stringify({ phase, at: Date.now() }));
  } catch {
    // Storage full or blocked: the replicated show row still answers offline.
  }
}

/**
 * MYK9-3072: the phase an offline desk goes by. Two sources, and the NEWER one wins: the replicated
 * show row (reaches every staff device; dated by when this device last synced it) and this device's
 * own last fresh server answer (dated when it was read). So a device told "draw" keeps refusing until
 * a later sync says otherwise, and a later sync of a method switched back lets it through again. One
 * exception: a replicated record that the draw ran always wins, because a draw never un-runs.
 * `null` when neither source knows the show.
 */
export async function offlineShowPhase(showId: string): Promise<ShowEntryMethod | null> {
  let replica: ShowEntryDrawFacts | null = null;
  let syncedAt = 0;
  try {
    const row = await replicatedShowsTable.getReplicatedRow(showId);
    if (row) {
      replica = row.data;
      syncedAt = row.lastSyncedAt ?? 0;
    }
  } catch {
    replica = null;
  }
  if (replica?.entryMethod === 'random_draw' && replica.entryDrawRanAt) return 'first_received';
  const fromReplica = replica ? entryPhaseFromFacts(replica) : null;
  const fromDevice = lastConfirmedShowPhase(showId);
  if (fromReplica && fromDevice) return syncedAt > fromDevice.at ? fromReplica : fromDevice.phase;
  return fromReplica ?? fromDevice?.phase ?? null;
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
