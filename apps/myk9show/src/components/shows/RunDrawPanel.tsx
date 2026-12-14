/**
 * MYK9-3045: the secretary's "Run the draw" panel, on the Waitlist page of a random-draw show.
 *
 * One click runs the show's single draw (`run_entry_draw`): every request is put in a seeded
 * random order, dogs that fit are entered and sent their normal payment-link offer, and the rest
 * wait in drawn order. The server refuses before entries close and a second run, and says why.
 * After it runs, the panel states what happened and keeps the record (seed and time).
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import { supabase } from '@/lib/supabase';
import { waitListSettingsKey } from './useWaitListSwitch';

interface DrawState {
  waitingRequests: number;
  run: {
    runAt: string;
    seed: string;
    requestCount: number;
    drawnIn: number;
    waitlisted: number;
    void: number;
  } | null;
}

const drawStateKey = (showId: string) => ['entry-draw-state', showId] as const;

async function readDrawState(showId: string): Promise<DrawState> {
  const [requests, run] = await Promise.all([
    supabase
      .from('entry_draw_requests')
      .select('id', { count: 'exact', head: true })
      .eq('show_id', showId)
      .eq('status', 'requested'),
    supabase
      .from('draw_runs')
      .select('run_at, seed, request_count, drawn_in_count, waitlisted_count, void_count')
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
        }
      : null,
  };
}

/** The refusals the draw raises are written for the secretary; anything else gets a fixed line. */
function drawErrorMessage(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (code === '55000' && message) return message;
  if (code === '42501') return 'Only this show’s secretary can run the draw.';
  return 'The draw did not run. Nothing was changed. Check your connection and try again.';
}

export function RunDrawPanel({ showId }: { showId: string }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);

  const { data } = useQuery({
    queryKey: drawStateKey(showId),
    queryFn: () => readDrawState(showId),
  });

  const runDraw = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('run_entry_draw', { p_show_id: showId });
      if (error) throw error;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
      void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
    },
  });

  if (!data) return null;
  const { run, waitingRequests } = data;

  return (
    <Card data-testid="run-draw-panel">
      <CardHeader>
        <CardTitle>Random draw</CardTitle>
        <CardDescription>
          {run
            ? 'The draw has run. Dogs drawn in were sent a payment link; the rest wait below in drawn order.'
            : 'Run the draw once entries have closed and any mailed entries are keyed. It can only be run once.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {run ? (
          <div className="space-y-1 text-sm">
            <p>
              {run.requestCount} requests: {run.drawnIn} drawn in, {run.waitlisted} waiting,{' '}
              {run.void} not eligible.
            </p>
            <p className="text-muted-foreground">
              Run {new Date(run.runAt).toLocaleString()}. Seed {run.seed}
            </p>
          </div>
        ) : (
          <>
            <p className="text-sm">
              {waitingRequests === 0
                ? 'No draw entries yet.'
                : `${waitingRequests} ${waitingRequests === 1 ? 'entry is' : 'entries are'} waiting for the draw.`}
            </p>
            <Button
              className="min-h-11"
              disabled={waitingRequests === 0 || runDraw.isPending}
              onClick={() => setConfirming(true)}
            >
              {runDraw.isPending ? 'Running the draw…' : 'Run the draw'}
            </Button>
          </>
        )}
        {runDraw.isError && (
          <p className="text-sm text-destructive" role="alert">
            {drawErrorMessage(runDraw.error)}
          </p>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Run the draw?"
        description={`This puts all ${waitingRequests} entries in a random order and offers places to the dogs that fit. It can't be run again or undone.`}
        confirmLabel="Run the draw"
        onConfirm={() => runDraw.mutate()}
      />
    </Card>
  );
}
