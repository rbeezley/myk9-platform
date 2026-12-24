// MYK9-3423: the draw facts the Show tools row and the Needs Attention item need. An online read,
// like the Run the draw panel itself; its key sits under `drawStateKey`, so running or undoing the
// draw refreshes it.

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { drawStateKey } from '@/components/shows/drawState';
import { getTrialTimezone } from '@/features/registries';
import { supabase } from '@/lib/supabase';

import { buildDrawDue, canDraw, type DrawDue, type ShowDrawFacts } from './showDrawDue';

interface ShowDraw extends ShowDrawFacts {
  run: boolean;
  /** No draw yet, on a show that can still have one. */
  awaiting: boolean;
  timeZone: string;
}

/**
 * This device's note that a show has a draw still to run, so a later read that fails is reported as
 * unchecked rather than as nothing to do. Blocked storage only loses that hint.
 */
const awaitingKey = (showId: string) => `myk9.drawAwaiting.v1.${showId}`;

function rememberAwaiting(showId: string, awaiting: boolean): void {
  try {
    if (awaiting) window.localStorage.setItem(awaitingKey(showId), '1');
    else window.localStorage.removeItem(awaitingKey(showId));
  } catch {
    // The live read still decides while online.
  }
}

function knownAwaiting(showId: string): boolean {
  try {
    return window.localStorage.getItem(awaitingKey(showId)) === '1';
  } catch {
    return false;
  }
}

/** `null` = not a random-draw show. */
async function readShowDraw(showId: string): Promise<ShowDraw | null> {
  const { data, error } = await supabase
    .from('shows')
    .select(
      'entry_method, status, draw_close_date, draw_close_time, entry_open_date, entry_open_time, entry_close_date, entry_close_time, draw_held_on, draw_held_time, trials(id, timezone)'
    )
    .eq('id', showId)
    .maybeSingle();
  if (error) throw error;
  if (data?.entry_method !== 'random_draw') {
    rememberAwaiting(showId, false);
    return null;
  }
  // Noted before the next reads, which can fail on their own.
  const open = canDraw(data.status);
  rememberAwaiting(showId, open);
  // draw_runs has no foreign key to shows, so it cannot be embedded above.
  const runs = await supabase.from('draw_runs').select('run_at').eq('show_id', showId).limit(1);
  if (runs.error) throw runs.error;
  const run = runs.data.length > 0;
  const awaiting = open && !run;
  if (run) rememberAwaiting(showId, false);
  let ended = false;
  if (awaiting) {
    const answer = await supabase.rpc('show_draw_period_ended', { p_show_id: showId });
    if (answer.error) throw answer.error;
    ended = answer.data === true;
  }
  return {
    status: data.status,
    run,
    awaiting,
    ended,
    drawCloseDate: data.draw_close_date,
    drawCloseTime: data.draw_close_time,
    entryOpenDate: data.entry_open_date,
    entryOpenTime: data.entry_open_time,
    entryCloseDate: data.entry_close_date,
    entryCloseTime: data.entry_close_time,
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
    refetchInterval: current => (current.state.data?.awaiting ? 60_000 : false),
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
    // With an earlier answer in hand, that answer says; without one, this device's note does.
    unread: failed && !!showId && (data ? data.awaiting : knownAwaiting(showId)),
  };
}
