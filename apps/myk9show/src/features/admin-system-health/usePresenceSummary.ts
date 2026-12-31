/**
 * Reads the active-user summary for the "Active users" card on /admin/health (MYK9-3023).
 * A deliberate direct RPC: site-admin-only, server-computed, not show-day data.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';

export interface PresenceDay {
  day: string;
  peak_users: number;
  peak_at: string;
}

export interface PresenceShow {
  show_id: string;
  name: string;
  start_date: string;
  end_date: string;
  peak_users: number;
  peak_at: string;
  entered_people: number;
}

/** MYK9-3866: a show that has not ended, whether or not anyone has been online for it. */
export interface UpcomingShow {
  show_id: string;
  name: string;
  start_date: string;
  entries_closed: boolean;
  entered_people: number;
}

export interface PresenceSummary {
  /** Absent until the database has the MYK9-3866 function. */
  upcoming?: UpcomingShow[] | undefined;
  active_now: number;
  days: PresenceDay[];
  shows: PresenceShow[];
}

export const PRESENCE_QUERY_KEY = ['admin', 'system-health', 'presence'] as const;

export function parsePresenceSummary(raw: unknown): PresenceSummary {
  const r = (raw ?? {}) as Partial<PresenceSummary>;
  return {
    active_now: typeof r.active_now === 'number' ? r.active_now : 0,
    days: Array.isArray(r.days) ? r.days : [],
    shows: Array.isArray(r.shows) ? r.shows : [],
    upcoming: Array.isArray(r.upcoming) ? r.upcoming : undefined,
  };
}

export async function fetchPresenceSummary(): Promise<PresenceSummary> {
  const { data, error } = await supabase.rpc('get_presence_summary', { p_days: 30 });
  if (error) throw error;
  return parsePresenceSummary(data);
}

export function usePresenceSummary() {
  return useQuery({
    queryKey: PRESENCE_QUERY_KEY,
    queryFn: fetchPresenceSummary,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}
