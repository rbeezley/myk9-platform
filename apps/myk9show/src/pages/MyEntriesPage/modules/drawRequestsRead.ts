/**
 * MYK9-3045 / MYK9-3075: reading the exhibitor's random-draw requests, and the copy for each.
 * Split from the card so My Shows can ask the same question (are there draw requests?) without
 * mounting the card.
 */

import { supabase } from '@/lib/supabase';

export interface DrawRequestLine {
  id: string;
  status: string;
  dogName: string;
  className: string;
  trialName: string;
  /** The linked wait-list row's status: it moves on after the draw (offered, accepted, expired...). */
  offerStatus: string | null;
  /** Empty when the class cannot be read (e.g. the show was taken down): the line says less, not "the show". */
  showName: string;
  /** The class's show and trial day, so the line sits in its show's row (MYK9-3433 step 5). */
  showId: string | null;
  trialDate: string | null;
  /** Void after a draw ran: the class was cancelled before it, so no place was drawn. */
  unsuccessful: boolean;
}

const OFFER_COPY: Record<string, string> = {
  offered:
    'Drawn in. Your payment link came by email and is under Needs your attention on My Shows. A place not paid for in time goes to the next dog.',
  accepted: 'Drawn in and entered. Your entry is on My Shows.',
  declined: 'You declined this place.',
  expired: 'The offer ran out before it was paid, and the place went to the next dog.',
  withdrawn: 'This place was withdrawn.',
  removed: 'The secretary took you off the waitlist.',
  waiting: 'Not drawn in. You are on the waitlist, in drawn order.',
};

export function lineCopy(line: {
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
    'Drawn in. Your payment link came by email and is under Needs your attention on My Shows. A place not paid for in time goes to the next dog.',
  waitlisted: 'Not drawn in. You are on the waitlist, in drawn order.',
  unplaced: 'Not drawn in, and the waitlist was full, so you are not on it. Nothing was charged.',
};

export const drawRequestsKey = (exhibitorId: string | undefined) =>
  ['entry-draw-requests', exhibitorId ?? ''] as const;

export async function readDrawRequests(exhibitorId: string): Promise<DrawRequestLine[]> {
  const { data: requests, error } = await supabase
    .from('entry_draw_requests')
    .select('id, status, class_id, dog_id, waitlist_entry_id, draw_run_id')
    .eq('exhibitor_id', exhibitorId)
    .in('status', ['requested', 'drawn_in', 'waitlisted', 'unplaced', 'void'])
    .order('created_at', { ascending: true });
  if (error) throw error;
  // A void request with no draw run is the exhibitor's own withdrawal; with one, the class was
  // cancelled before the draw and the exhibitor needs to be told.
  const told = (requests ?? []).filter(r => r.status !== 'void' || r.draw_run_id);
  if (told.length === 0) return [];
  // MYK9-3724: a deleted class, trial or show asks its exhibitors for nothing. Left out here and not
  // by row-level security, because a show's staff read every request for the draw checklist.
  const deleted = await supabase.rpc('my_deleted_request_class_ids');
  if (deleted.error) throw deleted.error;
  const deletedClassIds = new Set(deleted.data ?? []);
  const visible = told.filter(r => !deletedClassIds.has(r.class_id));
  if (visible.length === 0) return [];

  const classIds = [...new Set(visible.map(r => r.class_id))];
  const dogIds = [...new Set(visible.map(r => r.dog_id))];
  const waitlistIds = visible.flatMap(r => (r.waitlist_entry_id ? [r.waitlist_entry_id] : []));
  const [classes, dogs, offers] = await Promise.all([
    supabase
      .from('classes')
      .select('id, name, trials(name, date, shows(id, name))')
      .in('id', classIds),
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
      className: cls?.name ?? '',
      trialName: cls?.trials?.name ?? '',
      offerStatus: r.waitlist_entry_id
        ? (offerById.get(r.waitlist_entry_id) ?? (offers.error ? null : 'removed'))
        : null,
      showName: cls?.trials?.shows?.name ?? '',
      showId: cls?.trials?.shows?.id ?? null,
      trialDate: cls?.trials?.date ?? null,
    };
  });
}
