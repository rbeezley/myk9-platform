/**
 * useSelfCheckinEnabled — Resolves the self-check-in cascade for a class.
 *
 * Cascade: class.self_checkin_enabled ?? trial.self_checkin_enabled ?? show.self_checkin_enabled ?? true
 * Now reads from show_visibility_settings / trial_visibility_overrides / class_visibility_overrides tables.
 */
import { useMemo } from 'react';
import { createSelfCheckinBatchLoader } from './selfCheckinBatch';
import { useQueries, useQuery, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { resolveCheckinCascade } from '@myk9/secretary';

interface SelfCheckinResult {
  /** Whether self-check-in is enabled for this class */
  enabled: boolean;
  /** Human-readable reason when disabled (undefined when enabled) */
  reason: string | undefined;
  isLoading: boolean;
}

/**
 * Tri-state resolution of the self-check-in cascade for one class: whether
 * the server-side `self_checkin_entry` RPC will accept or refuse the write,
 * or whether that isn't known yet (still loading, or the read failed —
 * including offline, since this is a live Supabase read with no replicated
 * fallback). A caller that offers a check-in action must treat 'unknown' the
 * same as 'not-allowed' — never fall back to 'allowed' (MYK9-800 follow-up).
 */
export type SelfCheckinState = 'allowed' | 'not-allowed' | 'unknown';

/**
 * MYK9-3252: the answers live outside the `['classes']` prefix, which every class download
 * invalidates (three or four times in a cold start, so the 4-read batch went out 3-4 times).
 * Freshness comes from `refreshSelfCheckinAfterClassSync` and from the settings writes instead.
 */
export const selfCheckinKeys = {
  all: ['self-checkin'] as const,
  forClass: (classId: string | null) => ['self-checkin', classId] as const,
};

/**
 * An answer younger than this is not read again after a class download. Below the 60 s sync
 * cadence, so an open screen still refreshes on every regular pass; the burst of passes at
 * startup (and a scoped pass right after a full one) reuses the answer it just read.
 */
export const SELF_CHECKIN_REFRESH_MIN_AGE_MS = 45 * 1000;

/**
 * One shared refresh signal, called once per class download: every mounted answer old enough
 * is invalidated in ONE call, so their refetches start together and the batch loader still
 * sends one 4-read batch, never one per class. An answer already being read is left to finish.
 */
export function refreshSelfCheckinAfterClassSync(
  queryClient: QueryClient,
  now: number = Date.now()
): Promise<void> {
  return queryClient.invalidateQueries(
    {
      queryKey: selfCheckinKeys.all,
      predicate: query =>
        query.state.fetchStatus !== 'fetching' &&
        now - query.state.dataUpdatedAt >= SELF_CHECKIN_REFRESH_MIN_AGE_MS,
    },
    { cancelRefetch: false }
  );
}

/**
 * Fetch the cascade values and resolve locally.
 * Queries the class's trial and show to get IDs, then fetches all three settings rows.
 */
async function fetchSelfCheckinEnabled(classId: string): Promise<boolean> {
  // Get the class's trial and show IDs
  const { data: classRow, error: classError } = await supabase
    .from('classes')
    .select('trial_id, trials!inner(show_id)')
    .eq('id', classId)
    .single();

  if (classError) throw classError;
  if (!classRow) throw new Error('Could not find the class self-check-in settings.');

  const trialId = classRow.trial_id;
  const showId = classRow.trials.show_id;

  // Fetch all three levels in parallel
  const [showResult, trialResult, classResult] = await Promise.all([
    supabase
      .from('show_visibility_settings')
      .select('self_checkin_enabled')
      .eq('show_id', showId)
      .maybeSingle(),
    supabase
      .from('trial_visibility_overrides')
      .select('self_checkin_enabled')
      .eq('trial_id', trialId)
      .maybeSingle(),
    supabase
      .from('class_visibility_overrides')
      .select('self_checkin_enabled')
      .eq('class_id', classId)
      .maybeSingle(),
  ]);

  const settingsError = [showResult.error, trialResult.error, classResult.error].find(Boolean);
  if (settingsError) throw settingsError;

  const showCheckin = showResult.data?.self_checkin_enabled ?? null;
  const trialCheckin = trialResult.data?.self_checkin_enabled ?? null;
  const classCheckin = classResult.data?.self_checkin_enabled ?? null;

  return resolveCheckinCascade(showCheckin, trialCheckin, classCheckin);
}

/**
 * Shared query layer behind both batch hooks below — each class gets its own
 * cached query (also shared with the single-class `useSelfCheckinEnabled`).
 */
function useSelfCheckinQueries(classIds: string[]) {
  const loadSettings = useMemo(() => createSelfCheckinBatchLoader(), []);
  return useQueries({
    queries: classIds.map(classId => ({
      queryKey: selfCheckinKeys.forClass(classId),
      queryFn: () => loadSettings(classId),
      staleTime: 5 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
    })),
  });
}

/**
 * Batch version: resolves self-check-in cascade for multiple classes.
 * Uses useQueries so each class gets its own cached query (shared with useSelfCheckinEnabled).
 */
export function useSelfCheckinMap(classIds: string[]): Record<string, boolean> {
  const results = useSelfCheckinQueries(classIds);

  // `useQueries` hands back a fresh array on every render, so building the map
  // inline produced a new object identity every time. My Shows passes this map
  // to every MyShowDogCard, and MyShowDogCard is React.memo'd — one unstable prop
  // out of six was enough to defeat the memo entirely and re-render the whole
  // entry list on every parent render, including each replication sync tick.
  // Memoise on the resolved values rather than on `results`, whose identity is
  // exactly the thing that keeps changing.
  // Keep the optimistic default while a query has no answer, but fail closed
  // once React Query reports an actual settings error.
  const resolved = results.map(r => (r.isError ? false : (r.data ?? true)));
  const signature = resolved.map(v => (v ? '1' : '0')).join('');

  return useMemo(() => {
    const map: Record<string, boolean> = {};
    classIds.forEach((id, i) => {
      map[id] = resolved[i] ?? true;
    });
    return map;
    // `classIds` is memoised by the caller; `signature` collapses the query
    // results to a value-equal key so the map is rebuilt only when an answer
    // actually changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classIds, signature]);
}

/**
 * Tri-state batch version for callers that must never treat "no answer yet"
 * as "allowed" — an exhibitor-facing check-in action shows only on
 * 'allowed'; 'unknown' (still loading, or the read failed — including
 * offline) and 'not-allowed' both suppress it (MYK9-800 follow-up).
 * Shares the same underlying queries/cache as `useSelfCheckinMap`.
 */
export function useSelfCheckinStateMap(classIds: string[]): Record<string, SelfCheckinState> {
  const results = useSelfCheckinQueries(classIds);

  const resolved = results.map((r): SelfCheckinState => {
    if (r.isError) return 'unknown';
    if (r.data === undefined) return 'unknown';
    return r.data ? 'allowed' : 'not-allowed';
  });
  const signature = resolved.join(',');

  return useMemo(() => {
    const map: Record<string, SelfCheckinState> = {};
    classIds.forEach((id, i) => {
      map[id] = resolved[i] ?? 'unknown';
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classIds, signature]);
}

export function useSelfCheckinEnabled(classId: string | null): SelfCheckinResult {
  const { data, isLoading, isError } = useQuery({
    queryKey: selfCheckinKeys.forClass(classId),
    queryFn: () => fetchSelfCheckinEnabled(classId!),
    enabled: !!classId,
    staleTime: 5 * 60 * 1000, // 5 min — rarely changes mid-show
    gcTime: 10 * 60 * 1000,
  });

  // Failed refreshes retain cached data; an old `true` must not override an error.
  const enabled = classId === null ? true : !isError && (isLoading ? true : (data ?? false));

  return {
    enabled,
    reason: enabled
      ? undefined
      : isError
        ? 'Unable to load check-in settings. Please try again.'
        : 'Check-in disabled by show management',
    isLoading,
  };
}
