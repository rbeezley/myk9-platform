/**
 * Reads the last three weeks of nightly query-speed snapshots (MYK9-2932).
 *
 * A deliberate direct Supabase read of server-authoritative, site-admin-only data; it is not
 * show-day data, so it does not go through `@myk9/replication`. 30 counters x 21 nights stays under
 * PostgREST's 1000-row cap.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import type { QuerySpeedRow } from './querySpeedSelectors';

export const QUERY_SPEED_QUERY_KEY = ['admin', 'system-health', 'query-speed'] as const;
const WINDOW_DAYS = 21;

export async function fetchQuerySpeedRows(now: Date = new Date()): Promise<QuerySpeedRow[]> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from('query_speed_snapshots')
    .select('queryid, userid, toplevel, captured_at, label, calls, total_exec_time_ms, stats_since')
    .gte('captured_at', since)
    .order('captured_at', { ascending: true })
    .limit(1000);
  if (error) throw error;
  return (data ?? []) as QuerySpeedRow[];
}

export function useQuerySpeedSnapshots() {
  return useQuery({
    queryKey: QUERY_SPEED_QUERY_KEY,
    queryFn: () => fetchQuerySpeedRows(),
    staleTime: 5 * 60_000,
  });
}
