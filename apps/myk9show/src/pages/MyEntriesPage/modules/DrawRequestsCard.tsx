/**
 * MYK9-3045: the exhibitor's random-draw requests, on My Shows.
 *
 * A request is not an entry: nothing is charged and no place is held until the secretary runs
 * the draw. This lists each request with what happens next, and lets the exhibitor withdraw one
 * before the draw. When the read fails it says so and offers Try again (MYK9-3075). Hidden when there are none, so a show that does not use a draw never sees it.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { drawRequestsKey, lineCopy } from './drawRequestsRead';
import type { DrawRequestsState } from './useDrawRequests';

/** The state comes from the page, which also needs it, so the draw read runs once. */
export function DrawRequestsCard({ draw }: { draw: DrawRequestsState }) {
  const queryClient = useQueryClient();
  const { exhibitorId, lines, unavailable, retry } = draw;

  const withdraw = useMutation({
    mutationFn: async (requestId: string) => {
      const { error } = await supabase.rpc('withdraw_entry_draw_request', {
        p_request_id: requestId,
      });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: drawRequestsKey(exhibitorId) }),
  });

  if (unavailable) {
    return (
      <section
        data-testid="draw-requests-unavailable"
        aria-label="Your draw entries"
        className="space-y-2"
      >
        <h2 className="text-lg font-semibold text-foreground">Your draw entries</h2>
        <p className="text-sm text-muted-foreground" role="status">
          We could not load your draw entries. They are safe; this device just cannot reach them
          right now.
        </p>
        <div>
          <Button variant="outline" className="min-h-11" onClick={retry}>
            Try again
          </Button>
        </div>
      </section>
    );
  }

  if (lines.length === 0) return null;

  return (
    <section data-testid="draw-requests-card" aria-label="Your draw entries" className="space-y-2">
      {/* A plain left-aligned section like Needs your attention. It used the centered,
          wrapping strip layout, which centered the heading in a narrow column. */}
      <h2 className="text-lg font-semibold text-foreground">Your draw entries</h2>
      <ul className="space-y-2">
        {lines.map(line => (
          <li
            key={line.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <p className="break-words font-medium text-foreground">
                {line.dogName}
                {line.className ? `: ${line.className}` : ''}
                {line.trialName ? `, ${line.trialName}` : ''}
              </p>
              <p className="break-words text-sm text-muted-foreground">
                {line.showName ? `${line.showName}. ` : ''}
                {lineCopy(line)}
              </p>
            </div>
            {line.status === 'requested' && (
              <Button
                variant="outline"
                className="min-h-11"
                disabled={withdraw.isPending}
                onClick={() => withdraw.mutate(line.id)}
              >
                Withdraw
              </Button>
            )}
          </li>
        ))}
      </ul>
      {withdraw.isError && (
        <p className="text-sm text-destructive" role="alert">
          Couldn't withdraw that entry. Check your connection and try again.
        </p>
      )}
    </section>
  );
}
