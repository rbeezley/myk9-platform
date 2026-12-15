/**
 * MYK9-3045: the secretary's "Run the draw" panel, on the Waitlist page of a random-draw show.
 *
 * One click runs the show's single draw (`run_entry_draw`): every request is put in a seeded
 * random order, dogs that fit are entered and sent their normal payment-link offer, and the rest
 * wait in drawn order. The server refuses before the draw period ends (MYK9-3091) and a second run,
 * and says why.
 * After it runs, the panel states what happened and keeps the record (seed and time).
 */

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import { supabase } from '@/lib/supabase';
import { judgeDayCapacityKey } from '@/hooks/queries/useJudgeDayCapacity';
import { reconfirmShowPhase } from '@/features/registration/useShowEntryMethod';
import { waitListSettingsKey } from './useWaitListSwitch';
import { UnplacedDrawRequests } from './UnplacedDrawRequests';

interface DrawState {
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

  const { data, dataUpdatedAt, isError, isFetching, refetch } = useQuery({
    queryKey: drawStateKey(showId),
    queryFn: () => readDrawState(showId),
    // Requests arrive and are withdrawn while this page sits open: never show an old count.
    staleTime: 0,
    refetchOnMount: 'always',
  });
  // Another device may have changed the method: this device's old answer is not trusted until the
  // server confirms again (a failed refresh leaves the desk closed offline). Every successful draw-state
  // read means the server was reachable, so it asks again; the cached data itself is never the answer.
  useEffect(() => {
    void reconfirmShowPhase(showId);
  }, [showId, dataUpdatedAt]);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  const runDraw = useMutation({
    // An irreversible action must not wait in a queue and fire after the secretary has gone.
    networkMode: 'always',
    mutationFn: async () => {
      const { error } = await supabase.rpc('run_entry_draw', { p_show_id: showId });
      if (error) throw error;
    },
    onSuccess: () => void reconfirmShowPhase(showId),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: drawStateKey(showId) });
      void queryClient.invalidateQueries({ queryKey: waitListSettingsKey(showId) });
      // The waitlist, offers and capacity below were all changed by the draw.
      void queryClient.invalidateQueries({ queryKey: ['waitlist', showId] });
      void queryClient.invalidateQueries({ queryKey: judgeDayCapacityKey(showId) });
      // The waitlist and entries live in the local replica: ask for a pass so they catch up now.
      window.dispatchEvent(new Event('replication:sync-requested'));
    },
  });

  if (isError && !data) {
    return (
      <Card data-testid="run-draw-panel">
        <CardHeader>
          <CardTitle>Random draw</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-destructive" role="alert">
            Couldn&rsquo;t load the draw. Check your connection and try again.
          </p>
          <Button variant="outline" className="min-h-11" onClick={() => void refetch()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (!data) return null;
  const { run, waitingRequests } = data;

  return (
    <Card data-testid="run-draw-panel">
      <CardHeader>
        <CardTitle>Random draw</CardTitle>
        <CardDescription>
          {run
            ? 'The draw has run. Dogs drawn in were offered their place to pay for; the rest wait below in drawn order, as far as the waitlist size allows.'
            : 'Run the draw once the draw period has ended, which can be before entries close. It can only be run once. Mailed entries are keyed in from the registration wizard and go into the draw with the online ones. After the draw, entries are taken in the order received until entries close.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {run ? (
          <div className="space-y-1 text-sm">
            <p>
              {run.requestCount} requests: {run.drawnIn} drawn in, {run.waitlisted} waiting,{' '}
              {run.void} not eligible.
              {run.unplaced > 0
                ? ` ${run.unplaced} could not join the waitlist because it was full.`
                : ''}
            </p>
            {run.unplaced > 0 && <UnplacedDrawRequests showId={showId} total={run.unplaced} />}
            <p className="text-muted-foreground">
              Run {new Date(run.runAt).toLocaleString()}. Seed {run.seed}
            </p>
          </div>
        ) : (
          <>
            <p className="text-sm">
              {waitingRequests === 0
                ? 'No draw entries yet. If none are coming, you can still run the draw to close it.'
                : `${waitingRequests} ${waitingRequests === 1 ? 'entry is' : 'entries are'} waiting for the draw.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11"
                disabled={runDraw.isPending || offline}
                onClick={async () => {
                  // Count again first, so the dialog names the total the draw will process. A failed
                  // refresh, or a draw someone else just ran, must never open the confirmation.
                  const fresh = await refetch();
                  if (fresh.isError || !fresh.data || fresh.data.run) return;
                  setConfirming(true);
                }}
              >
                {runDraw.isPending ? 'Running the draw…' : 'Run the draw'}
              </Button>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={isFetching}
                onClick={() => void refetch()}
              >
                Refresh count
              </Button>
            </div>
            {offline && (
              <p className="text-sm text-muted-foreground">
                You are offline. Reconnect to run the draw.
              </p>
            )}
          </>
        )}
        {isError && data && !run && (
          <p className="text-sm text-destructive" role="alert">
            Couldn&rsquo;t refresh the count. Check your connection and try again.
          </p>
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
