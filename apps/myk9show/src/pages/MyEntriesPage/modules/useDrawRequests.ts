/**
 * MYK9-3045/3072: the exhibitor's random-draw requests, read for My Shows.
 *
 * Shared by the draw card and the page, so the page can leave out its first-run "you haven't
 * entered any shows yet" message when a draw request exists. The device remembers that this
 * exhibitor has draw requests, so a failed read can say so instead of hiding the card.
 */
import { useQuery } from '@tanstack/react-query';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { supabase } from '@/lib/supabase';
import {
  rememberDrawRequests,
  remembersDrawRequests,
} from '@/features/registration/drawRequestsMemory';

export interface DrawRequestLine {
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

export const drawRequestsKey = (exhibitorId: string | undefined) =>
  ['entry-draw-requests', exhibitorId ?? ''] as const;

async function readDrawRequests(exhibitorId: string): Promise<DrawRequestLine[]> {
  const { data: requests, error } = await supabase
    .from('entry_draw_requests')
    .select('id, status, class_id, dog_id, waitlist_entry_id, draw_run_id')
    .eq('exhibitor_id', exhibitorId)
    .in('status', ['requested', 'drawn_in', 'waitlisted', 'void'])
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

/** A fresh read from the server is the only thing that may set or clear what the device remembers. */
async function readAndRemember(exhibitorId: string): Promise<DrawRequestLine[]> {
  const lines = await readDrawRequests(exhibitorId);
  rememberDrawRequests(exhibitorId, lines.length > 0);
  return lines;
}

export function useDrawRequests() {
  const { profile } = useExhibitorProfile();
  const exhibitorId = profile?.id;

  const query = useQuery({
    queryKey: drawRequestsKey(exhibitorId),
    enabled: !!exhibitorId,
    // A request filed a moment ago must show on arrival, never a cached empty list.
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () => readAndRemember(exhibitorId as string),
  });

  const lines = query.data ?? [];
  // A cached empty list is not an answer: only a read made since this page opened confirms "none".
  const confirmed = query.isSuccess && query.isFetchedAfterMount && !query.isFetching;
  /** This device knows of draw requests that the page has not been able to show yet. */
  const unresolved =
    !!exhibitorId && lines.length === 0 && !confirmed && remembersDrawRequests(exhibitorId);

  return {
    exhibitorId,
    lines,
    /** Known requests are unresolved and none are coming: the read failed, or it waits offline. */
    unavailable: unresolved && (query.isError || query.fetchStatus === 'paused'),
    /** Known requests not yet shown: the page leaves out its first-run "no shows" message. */
    unresolved,
    retrying: query.isFetching && query.fetchStatus !== 'paused',
    retry: () => void query.refetch(),
  };
}
