// MYK9-3423: the draw facts the Show tools row and the Needs Attention item need. An online read,
// like the Run the draw panel itself; its key sits under `drawStateKey`, so running or undoing the
// draw refreshes it.

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { drawStateKey } from '@/components/shows/drawState';
import { getTrialTimezone } from '@/features/registries';
import { confirmedShowPhase } from '@/features/registration/useShowEntryMethod';
import { supabase } from '@/lib/supabase';

import { buildDrawDue, type DrawDue, type ShowDrawFacts } from './showDrawDue';

interface ShowDraw extends ShowDrawFacts {
  run: boolean;
  timeZone: string;
}

/** `null` = not a random-draw show. */
async function readShowDraw(showId: string): Promise<ShowDraw | null> {
  const { data, error } = await supabase
    .from('shows')
    .select(
      'entry_method, status, draw_close_date, entry_close_date, draw_held_on, draw_held_time, trials(id, timezone)'
    )
    .eq('id', showId)
    .maybeSingle();
  if (error) throw error;
  if (data?.entry_method !== 'random_draw') return null;
  // draw_runs has no foreign key to shows, so it cannot be embedded above.
  const runs = await supabase.from('draw_runs').select('run_at').eq('show_id', showId).limit(1);
  if (runs.error) throw runs.error;
  const run = runs.data.length > 0;
  let ended = false;
  if (!run) {
    const answer = await supabase.rpc('show_draw_period_ended', { p_show_id: showId });
    if (answer.error) throw answer.error;
    ended = answer.data === true;
  }
  return {
    status: data.status,
    run,
    ended,
    drawCloseDate: data.draw_close_date,
    entryCloseDate: data.entry_close_date,
    heldOn: data.draw_held_on,
    heldTime: data.draw_held_time,
    timeZone: getTrialTimezone(data.trials[0]),
  };
}

export interface ShowDrawView {
  /** Set for a random-draw show; says whether its draw has run. */
  draw: { run: boolean } | undefined;
  /** The Needs Attention item, when the draw is waiting to be run. */
  due: DrawDue | null;
  pending: boolean;
  /** A show known to be a draw show could not be checked. */
  unread: boolean;
}

export function useShowDraw(showId: string | undefined): ShowDrawView {
  const query = useQuery({
    queryKey: [...drawStateKey(showId ?? ''), 'summary'],
    enabled: !!showId,
    staleTime: 60_000,
    // A draw run on another device, or a draw period ending while the page sits open.
    refetchInterval: current => (current.state.data && !current.state.data.run ? 60_000 : false),
    queryFn: () => readShowDraw(showId as string),
  });
  const data = query.data ?? undefined;
  // Stable between reads, so the attention list is not rebuilt on every render. A new read (each
  // minute on a draw show) re-asks the clock, which is what turns "Prepare" into "Run".
  const due = useMemo(
    () => (data ? buildDrawDue(data, new Date(query.dataUpdatedAt), data.timeZone) : null),
    [data, query.dataUpdatedAt]
  );
  const failed = query.isError || query.fetchStatus === 'paused';
  return {
    draw: data ? { run: data.run } : undefined,
    due,
    pending: query.isLoading,
    unread:
      failed &&
      !!showId &&
      (data
        ? !data.run
        : query.data === undefined && confirmedShowPhase(showId)?.phase === 'random_draw'),
  };
}
