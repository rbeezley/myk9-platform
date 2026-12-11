/**
 * Reads the last three weeks of nightly query-speed snapshots (MYK9-2932).
 *
 * A deliberate direct Supabase read of server-authoritative, site-admin-only data; it is not
 * show-day data, so it does not go through `@myk9/replication`. PostgREST caps a response at 1000
 * rows, so the read pages until a short page: a silently cut-off read would drop whole nights.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import type { QuerySpeedRow } from './querySpeedSelectors';

export const QUERY_SPEED_QUERY_KEY = ['admin', 'system-health', 'query-speed'] as const;
const WINDOW_DAYS = 21;
const PAGE = 1000;
const MAX_PAGES = 20;

export async function fetchQuerySpeedRows(now: Date = new Date()): Promise<QuerySpeedRow[]> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString();
  const rows: QuerySpeedRow[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await supabase
      .from('query_speed_snapshots')
      .select('queryid, captured_at, label, delta_calls, delta_total_ms')
      .gte('captured_at', since)
      .order('captured_at', { ascending: true })
      .order('id', { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as QuerySpeedRow[]));
    if ((data ?? []).length < PAGE) return rows;
  }
  throw new Error('Query speed snapshots exceeded the read limit');
}

export function useQuerySpeedSnapshots() {
  return useQuery({
    queryKey: QUERY_SPEED_QUERY_KEY,
    queryFn: () => fetchQuerySpeedRows(),
    staleTime: 5 * 60_000,
  });
}
