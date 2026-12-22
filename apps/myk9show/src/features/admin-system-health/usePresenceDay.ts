/**
 * Reads one day of 5-minute active-user counts for the chart on /admin/health (MYK9-3351).
 * A deliberate direct RPC: site-admin-only, server-computed, not show-day data.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import type { PresenceDayData } from './presenceDay';

async function fetchPresenceDay(
  day: string | null,
  showId: string | null
): Promise<PresenceDayData> {
  // Not in the generated types until the migration is applied and they are regenerated.
  const params = { p_day: day, p_show_id: showId };
  const { data, error } = await supabase.rpc('get_presence_day' as never, params as never);
  if (error) throw error;
  const result = data as unknown as PresenceDayData | null;
  // A shape we cannot read is a failed read, never an empty day.
  if (!result || !Array.isArray(result.points) || !Array.isArray(result.shows))
    throw new Error('Unreadable active-user counts');
  return result;
}

/** `day` null means today, so the chart follows midnight. */
export function usePresenceDay(day: string | null, showId: string | null) {
  return useQuery({
    queryKey: ['admin', 'system-health', 'presence-day', day, showId],
    queryFn: () => fetchPresenceDay(day, showId),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}
