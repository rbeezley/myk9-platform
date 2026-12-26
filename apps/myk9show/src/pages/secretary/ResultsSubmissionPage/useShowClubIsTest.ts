import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';

/**
 * Whether this show's club is a test club (`clubs.is_demo`). Sending results is
 * an online-only path, so this is a direct read. While it loads `isPending` is
 * true and the page keeps Send hidden; if the read fails the page offers Send
 * anyway and relies on the server's refusal.
 */
export function useShowClubIsTest(showId: string | undefined) {
  const query = useQuery({
    queryKey: ['results-submission', 'club-is-test', showId],
    enabled: !!showId,
    // One retry: a failed lookup falls back to showing Send (the server refuses),
    // so a long backoff would only hold the button row back.
    retry: 1,
    // `null` = the read named no club or no flag, which is not the same answer as "not a test club".
    queryFn: async (): Promise<boolean | null> => {
      const { data, error } = await supabase
        .from('shows')
        .select('clubs(is_demo)')
        .eq('id', showId ?? '')
        .maybeSingle();
      if (error) throw error;
      const club = data?.clubs as { is_demo: boolean | null } | null | undefined;
      return club?.is_demo ?? null;
    },
  });
  return {
    isTestClub: query.data === true,
    isPending: !!showId && query.isPending,
    /** A read said this club is not a test club; a failed, missing or empty one says neither. */
    isOrdinaryClub: query.data === false && !query.isRefetchError,
  };
}
