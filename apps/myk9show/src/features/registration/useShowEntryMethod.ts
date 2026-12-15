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

/**
 * What the server last told this device about the show, kept so the offline desk has an answer.
 *
 * Written ONLY by fetchShowEntryMethod, i.e. by the server's own answer, with the time it arrived.
 * Nothing a local write, a replica row or a cached screen says is stored here, so a stale local belief
 * can never pose as a confirmation. A new key: the earlier unverified hints are ignored.
 */
const phaseKey = (showId: string) => `myk9.showEntryPhase.v2.${showId}`;

export interface ConfirmedShowPhase {
  phase: ShowEntryMethod;
  confirmedAt: string;
}

export function confirmedShowPhase(showId: string): ConfirmedShowPhase | null {
  try {
    const raw = window.localStorage.getItem(phaseKey(showId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ConfirmedShowPhase> | null;
    if (
      (parsed?.phase === 'random_draw' || parsed?.phase === 'first_received') &&
      typeof parsed.confirmedAt === 'string'
    ) {
      return { phase: parsed.phase, confirmedAt: parsed.confirmedAt };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Per-show generation, advanced whenever the stored answer is dropped. A read that started before the drop
 * must not write its (older) answer back, so it only records when the generation is unchanged.
 */
const generations = new Map<string, number>();
const generationOf = (showId: string) => generations.get(showId) ?? 0;

function recordConfirmedPhase(showId: string, phase: ShowEntryMethod): void {
  try {
    const record: ConfirmedShowPhase = { phase, confirmedAt: new Date().toISOString() };
    window.localStorage.setItem(phaseKey(showId), JSON.stringify(record));
  } catch {
    // Storage full or blocked: the live read still decides when online, and the desk fails closed.
  }
}

export async function fetchShowEntryMethod(showId: string): Promise<ShowEntryMethod> {
  // The phase, not the setting: a draw show behaves as first-received once its draw has run.
  const startedAt = generationOf(showId);
  const { data, error } = await supabase.rpc('show_entry_phase', { p_show_id: showId });
  if (error) throw error;
  const phase = data === 'random_draw' ? 'random_draw' : 'first_received';
  // The caller still gets the answer; it is only stored when nothing invalidated the record meanwhile.
  if (generationOf(showId) === startedAt) recordConfirmedPhase(showId, phase);
  return phase;
}

function dropConfirmedPhase(showId: string): void {
  generations.set(showId, generationOf(showId) + 1);
  try {
    window.localStorage.removeItem(phaseKey(showId));
  } catch {
    // Blocked storage holds no record to trust either.
  }
}

/**
 * The one place that decides what happens to this device's answer when the show's method may have changed.
 * `changed: true` means the server just accepted a method change: the old answer is certainly obsolete and
 * is dropped even offline. Otherwise (panel opened) the answer is dropped only when online, then the server
 * is asked, so a failed ask leaves the offline desk closed. Offline and unchanged, the last server answer
 * stays (a draw that already ran cannot be undone).
 */
export async function reconfirmShowPhase(
  showId: string,
  options: { changed?: boolean } = {}
): Promise<void> {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (options.changed === true) dropConfirmedPhase(showId);
  if (offline) return;
  dropConfirmedPhase(showId);
  try {
    await fetchShowEntryMethod(showId);
  } catch {
    // The record stays dropped until the server answers.
  }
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
