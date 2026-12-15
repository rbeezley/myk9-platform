/**
 * MYK9-3045: the exhibitor's random-draw requests, on My Shows.
 *
 * A request is not an entry: nothing is charged and no place is held until the secretary runs
 * the draw. This lists each request with what happens next, and lets the exhibitor withdraw one
 * before the draw. Hidden when there are none, so a show that does not use a draw never sees it.
 * When the read fails for an exhibitor this device knows has requests, it says so with a retry
 * (MYK9-3072) rather than vanishing.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { drawRequestsKey, useDrawRequests } from './useDrawRequests';

const OFFER_COPY: Record<string, string> = {
  offered:
    'Drawn in. Your payment link came by email and is under Waiting for you. A place not paid for in time goes to the next dog.',
  accepted: 'Drawn in and entered. Your entry is under My entries.',
  declined: 'You declined this place.',
  expired: 'The offer ran out before it was paid, and the place went to the next dog.',
  withdrawn: 'This place was withdrawn.',
  removed: 'The secretary took you off the waitlist.',
  waiting: 'Not drawn in. You are on the waitlist, in drawn order.',
};

function lineCopy(line: {
  status: string;
  offerStatus: string | null;
  unsuccessful: boolean;
}): string {
  if (line.unsuccessful) {
    return 'No place was drawn: this class was cancelled before the draw. Nothing was charged.';
  }
  return (
    (line.offerStatus ? OFFER_COPY[line.offerStatus] : undefined) ?? STATUS_COPY[line.status] ?? ''
  );
}

const STATUS_COPY: Record<string, string> = {
  requested: 'In the draw. Nothing is charged unless you are drawn in.',
  drawn_in:
    'Drawn in. Your payment link came by email and is under Waiting for you. A place not paid for in time goes to the next dog.',
  waitlisted: 'Not drawn in. You are on the waitlist, in drawn order.',
};

export function DrawRequestsCard() {
  const { exhibitorId, lines, unavailable, retrying, retry } = useDrawRequests();
  const queryClient = useQueryClient();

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
        data-testid="draw-requests-card"
        aria-label="Your draw entries"
        className="myk9-entries-strip flex-col items-stretch gap-2"
      >
        <h2 className="text-base font-semibold">Your draw entries</h2>
        <p className="text-sm text-muted-foreground" role="status">
          We couldn't load your draw entries. Check your connection and try again.
        </p>
        <Button
          variant="outline"
          className="min-h-11 self-start"
          disabled={retrying}
          onClick={retry}
        >
          {retrying ? 'Trying again...' : 'Try again'}
        </Button>
      </section>
    );
  }

  if (lines.length === 0) return null;

  return (
    <section
      data-testid="draw-requests-card"
      aria-label="Your draw entries"
      className="myk9-entries-strip flex-col items-stretch gap-2"
    >
      <h2 className="text-base font-semibold">Your draw entries</h2>
      <ul className="space-y-2">
        {lines.map(line => (
          <li key={line.id} className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium">
                {line.dogName}: {line.className}
                {line.trialName ? `, ${line.trialName}` : ''}
              </p>
              <p className="text-sm text-muted-foreground">
                {line.showName}. {lineCopy(line)}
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
