/**
 * MYK9-3045: a draw show's draw state (requests waiting, and the run once it has happened), one read shared
 * by the Run the draw panel and the draw period field (MYK9-3091), so running the draw updates both.
 */
import { supabase } from '@/lib/supabase';

export interface DrawState {
  waitingRequests: number;
  run: {
    runAt: string;
    seed: string;
    requestCount: number;
    drawnIn: number;
    waitlisted: number;
    void: number;
    unplaced: number;
  } | null;
}

export const drawStateKey = (showId: string) => ['entry-draw-state', showId] as const;
/** MYK9-3412: whether the draw can be undone (drawUndo). */
export const drawUndoKey = (showId: string) => ['entry-draw-undo', showId] as const;

export async function readDrawState(showId: string): Promise<DrawState> {
  const [requests, run] = await Promise.all([
    supabase
      .from('entry_draw_requests')
      .select('id', { count: 'exact', head: true })
      .eq('show_id', showId)
      .eq('status', 'requested'),
    supabase
      .from('draw_runs')
      .select(
        'run_at, seed, request_count, drawn_in_count, waitlisted_count, void_count, unplaced_count'
      )
      .eq('show_id', showId)
      .maybeSingle(),
  ]);
  if (requests.error) throw requests.error;
  if (run.error) throw run.error;
  return {
    waitingRequests: requests.count ?? 0,
    run: run.data
      ? {
          runAt: run.data.run_at,
          seed: run.data.seed,
          requestCount: run.data.request_count,
          drawnIn: run.data.drawn_in_count,
          waitlisted: run.data.waitlisted_count,
          void: run.data.void_count,
          unplaced: run.data.unplaced_count,
        }
      : null,
  };
}
