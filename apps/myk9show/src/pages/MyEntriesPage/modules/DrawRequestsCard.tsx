/**
 * MYK9-3045: the exhibitor's random-draw requests, on My Shows.
 *
 * A request is not an entry: nothing is charged and no place is held until the secretary runs
 * the draw. This lists each request with what happens next, and lets the exhibitor withdraw one
 * before the draw. Hidden when there are none, so a show that does not use a draw never sees it.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { supabase } from '@/lib/supabase';

interface DrawRequestLine {
  id: string;
  status: string;
  dogName: string;
  className: string;
  trialName: string;
  /** The linked wait-list row's status: it moves on after the draw (offered, accepted, expired...). */
  offerStatus: string | null;
  showName: string;
  /** Void after a draw ran: the class was cancelled before it, so no place was drawn. */
  unsuccessful: boolean;
}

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
  unplaced:
    'Not drawn in, and the waitlist was full, so you are not on it. Nothing was charged.',
};

const drawRequestsKey = (exhibitorId: string | undefined) =>
  ['entry-draw-requests', exhibitorId ?? ''] as const;

async function readDrawRequests(exhibitorId: string): Promise<DrawRequestLine[]> {
  const { data: requests, error } = await supabase
    .from('entry_draw_requests')
    .select('id, status, class_id, dog_id, waitlist_entry_id, draw_run_id')
    .eq('exhibitor_id', exhibitorId)
    .in('status', ['requested', 'drawn_in', 'waitlisted', 'unplaced', 'void'])
    .order('created_at', { ascending: true });
  if (error) throw error;
  // A void request with no draw run is the exhibitor's own withdrawal; with one, the class was
  // cancelled before the draw and the exhibitor needs to be told.
  const visible = (requests ?? []).filter(r => r.status !== 'void' || r.draw_run_id);
  if (visible.length === 0) return [];

  const classIds = [...new Set(visible.map(r => r.class_id))];
  const dogIds = [...new Set(visible.map(r => r.dog_id))];
  const waitlistIds = visible.flatMap(r => (r.waitlist_entry_id ? [r.waitlist_entry_id] : []));
  const [classes, dogs, offers] = await Promise.all([
    supabase.from('classes').select('id, name, trials(name, shows(name))').in('id', classIds),
    supabase.from('dogs').select('id, call_name, name').in('id', dogIds),
    waitlistIds.length > 0
      ? supabase.from('waitlist_entries').select('id, status').in('id', waitlistIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (classes.error) throw classes.error;
  if (dogs.error) throw dogs.error;
  // An unreadable offer falls back to the request's own wording rather than hiding the line.
  const offerById = new Map((offers.data ?? []).map(o => [o.id, o.status]));
  const classById = new Map((classes.data ?? []).map(c => [c.id, c]));
  const dogById = new Map((dogs.data ?? []).map(d => [d.id, d]));

  return visible.map(r => {
    const cls = classById.get(r.class_id);
    const dog = dogById.get(r.dog_id);
    return {
      id: r.id,
      status: r.status,
      unsuccessful: r.status === 'void',
      dogName: dog?.call_name || dog?.name || 'Your dog',
      className: cls?.name ?? 'A class',
      trialName: cls?.trials?.name ?? '',
      offerStatus: r.waitlist_entry_id
        ? (offerById.get(r.waitlist_entry_id) ?? (offers.error ? null : 'removed'))
        : null,
      showName: cls?.trials?.shows?.name ?? 'the show',
    };
  });
}

export function DrawRequestsCard() {
  const { profile } = useExhibitorProfile();
  const exhibitorId = profile?.id;
  const queryClient = useQueryClient();

  const { data: lines = [] } = useQuery({
    queryKey: drawRequestsKey(exhibitorId),
    enabled: !!exhibitorId,
    // A request filed a moment ago must show on arrival, never a cached empty list.
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () => readDrawRequests(exhibitorId as string),
  });

  const withdraw = useMutation({
    mutationFn: async (requestId: string) => {
      const { error } = await supabase.rpc('withdraw_entry_draw_request', {
        p_request_id: requestId,
      });
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: drawRequestsKey(exhibitorId) }),
  });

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
