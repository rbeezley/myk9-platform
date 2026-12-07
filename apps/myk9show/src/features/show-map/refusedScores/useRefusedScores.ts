import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import type { RefusedScoreRecord } from './refusedScoreRows';

/**
 * MYK9-2017: the refused scores judges' devices reported for one show (Show Desk). An online read:
 * the reports exist only on the server. Re-read every minute while Show Desk is open, since a
 * judge's device can report at any time.
 */
export const refusedScoresKey = (showId: string) => ['refused-scores', showId] as const;

const REFRESH_MS = 60_000;

async function readRefusedScores(showId: string): Promise<RefusedScoreRecord[]> {
  const { data, error } = await supabase.rpc('list_open_refused_scores', { p_show_id: showId });
  if (error) throw error;
  return (data ?? []) as RefusedScoreRecord[];
}

export function useRefusedScores(showId: string, enabled: boolean) {
  return useQuery({
    queryKey: refusedScoresKey(showId),
    queryFn: () => readRefusedScores(showId),
    enabled,
    // Offline must fail, never pause: a paused read leaves no error, and an empty card would
    // claim nothing was refused (owner decision 2026-12-06, Codex round 4).
    networkMode: 'always',
    retry: false,
    refetchInterval: REFRESH_MS,
  });
}

/** Done: the secretary keyed it or decided not to. Closes this dog's report and older ones. */
export function useMarkRefusedScoreHandled(showId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reportId: string) => {
      const { error } = await supabase.rpc('mark_refused_score_handled', {
        p_report_id: reportId,
      });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: refusedScoresKey(showId) }),
  });
}
