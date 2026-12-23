/**
 * MYK9-3045: the secretary's "Run the draw" panel, on the Waitlist page of a random-draw show.
 *
 * Before the draw it lists every waiting entry for the secretary to check (MYK9-3412).
 * One click then runs the show's single draw (`run_entry_draw`): every request is put in a seeded
 * random order, dogs that fit are entered and sent their normal payment-link offer, and the rest
 * wait in drawn order. The server refuses before the draw period ends (MYK9-3091) and a second run,
 * and says why.
 * After it runs, the panel states what happened and keeps the record (seed and time), and offers the one
 * undo a paper-only draw allows (UndoDraw).
 */

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';
import { supabase } from '@/lib/supabase';
import { reconfirmShowPhase } from '@/features/registration/useShowEntryMethod';
import { drawStateKey, readDrawState } from './drawState';
import { DrawEntriesList } from './DrawEntriesList';
import { drawEntriesKey, drawEntriesSignature, readDrawEntries } from './drawEntries';
import { removeDrawErrorMessage, useRemoveDrawEntry } from './useRemoveDrawEntry';
import { UnplacedDrawRequests } from './UnplacedDrawRequests';
import { UndoDraw } from './UndoDraw';
import { useDrawUndoStatus } from './drawUndo';
import { invalidateAfterDraw } from './invalidateAfterDraw';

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
  // MYK9-3412: the list she checks before the one draw. The tick belongs to the list as it was ticked.
  const list = useQuery({
    queryKey: drawEntriesKey(showId),
    queryFn: () => readDrawEntries(showId),
    enabled: data !== undefined && !data.run,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const [checkedList, setCheckedList] = useState<string | null>(null);
  const [listChanged, setListChanged] = useState(false);
  const remove = useRemoveDrawEntry(showId);
  const [reading, setReading] = useState(false);
  const undo = useDrawUndoStatus(showId);
  const undoStatus = undo.data;
  const entries = list.data;
  const signature = entries ? drawEntriesSignature(entries) : null;
  const checked = signature !== null && checkedList === signature;
  // An empty list has nothing to check; a list that could not be read is never checked.
  const readyToRun = !list.isError && entries !== undefined && (entries.length === 0 || checked);
  // Another device may have changed the method: this device's old answer is not trusted until the
  // server confirms again (a failed refresh leaves the desk closed offline). Every successful draw-state
  // read means the server was reachable, so it asks again; the cached data itself is never the answer.
  useEffect(() => {
    void reconfirmShowPhase(showId);
  }, [showId, dataUpdatedAt]);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  // One rule for the confirmation: it stays open only while the list it named is still the ticked one.
  // A refetch or a removal that changes the list closes it, so it can never confirm another list.
  if (confirming && (!readyToRun || remove.isPending)) {
    setConfirming(false);
    setListChanged(true);
  }

  const runDraw = useMutation({
    // An irreversible action must not wait in a queue and fire after the secretary has gone.
    networkMode: 'always',
    mutationFn: async (expected: string[]) => {
      const { error } = await supabase.rpc('run_entry_draw', {
        p_show_id: showId,
        p_expected_request_ids: expected,
      });
      if (error) throw error;
    },
    onSettled: () => invalidateAfterDraw(queryClient, showId),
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
  const { run } = data;
  const waitingCount = entries?.length ?? data.waitingRequests;
  const mailed = entries?.filter(e => e.mailed).length ?? 0;
  // Only a paper-only draw can be undone, and only once; the server decides again after the draw.
  const paperOnly = entries !== undefined && mailed === entries.length;
  // Promised only on a current answer from the server: not knowing is not "one undo left".
  const undoKnown = undo.isSuccess && !undo.isError && !!undoStatus;
  const undoable = paperOnly && undoKnown && !undoStatus.undone;

  return (
    <Card data-testid="run-draw-panel">
      <CardHeader>
        <CardTitle>Random draw</CardTitle>
        <CardDescription>
          {run
            ? 'The draw has run. Dogs drawn in were offered their place to pay for; the rest wait below in drawn order, as far as the waitlist size allows.'
            : 'Run the draw once the draw period has ended, which can be before entries close. A show has one draw, and only a paper-only draw can be undone, once. Mailed entries are keyed in from the registration wizard and go into the draw with the online ones. After the draw, entries are taken in the order received until entries close.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {undoStatus?.undone && (
          <p className="text-sm">
            The draw run {new Date(undoStatus.undone.runAt).toLocaleString()} was undone{' '}
            {new Date(undoStatus.undone.undoneAt).toLocaleString()}. Reason:{' '}
            {undoStatus.undone.reason}
          </p>
        )}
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
            {undoStatus && <UndoDraw showId={showId} status={undoStatus} />}
          </div>
        ) : (
          <>
            <p className="text-sm">
              {waitingCount === 0
                ? 'No draw entries yet. If none are coming, you can still run the draw to close it.'
                : `${waitingCount} ${waitingCount === 1 ? 'entry is' : 'entries are'} waiting for the draw.`}
              {entries && entries.length > 0
                ? ` ${mailed} mailed, ${entries.length - mailed} online.`
                : ''}
            </p>
            {entries && entries.length > 0 && (
              <DrawEntriesList
                showId={showId}
                entries={entries}
                disabled={offline || remove.isPending}
                onRemove={entry => remove.mutate(entry)}
              />
            )}
            {list.isError && (
              <p className="text-sm text-destructive" role="alert">
                Couldn&rsquo;t load the list of draw entries. Refresh before you run the draw.
              </p>
            )}
            {entries && entries.length > 0 && (
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <Checkbox
                  checked={checked}
                  onCheckedChange={value => {
                    setCheckedList(value === true ? signature : null);
                    setListChanged(false);
                  }}
                />
                Every entry received in the draw period is on this list
              </label>
            )}
            {listChanged && (
              <p className="text-sm text-destructive" role="alert">
                The list changed, so the draw did not run. Check it again and tick the box.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11"
                disabled={
                  runDraw.isPending || remove.isPending || reading || offline || !readyToRun
                }
                onClick={async () => {
                  // Read again first, so the dialog names the total the draw will process. A failed
                  // refresh, a list that changed since the tick, or a draw someone else just ran
                  // must never open the confirmation.
                  setReading(true);
                  const [fresh, freshList] = await Promise.all([
                    refetch(),
                    list.refetch(),
                    undo.refetch(),
                  ]);
                  setReading(false);
                  if (fresh.isError || !fresh.data || fresh.data.run) return;
                  if (freshList.isError || !freshList.data) return;
                  const same = drawEntriesSignature(freshList.data) === signature;
                  setListChanged(!same);
                  if (same) setConfirming(true);
                }}
              >
                {runDraw.isPending ? 'Running the draw…' : 'Run the draw'}
              </Button>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={isFetching || list.isFetching}
                onClick={() => {
                  void refetch();
                  void list.refetch();
                }}
              >
                Refresh list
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
        {remove.isError && (
          <p className="text-sm text-destructive" role="alert">
            {removeDrawErrorMessage(remove.error, remove.variables)}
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
        description={`${waitingCount === 0 ? 'There are no entries to draw, so this closes the draw.' : `This puts ${waitingCount === 1 ? 'the 1 entry' : `all ${waitingCount} entries`} in a random order and offers places to the dogs that fit.`} ${undoable ? 'You can undo it once, within 48 hours, if no money is recorded and nothing else has changed.' : paperOnly && !undoKnown ? "It can't be run again." : "It can't be run again or undone."}`}
        confirmLabel="Run the draw"
        onConfirm={() => runDraw.mutate((entries ?? []).map(e => e.id))}
      />
    </Card>
  );
}
