// The reads the ring-proximity trigger can start before it knows anything
// else: the class's entries, the server's places and the class name depend only
// on `classId`, so they run together (MYK9-1372). Everything after them is
// sequential because each step needs the previous result: favorites need the
// queue's armbands, preferences need the candidate user ids.
//
// The places come from `entry_queue_places_for_classes`, the one place-in-line
// rule (MYK9-2519). Nothing here filters or orders the queue.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import type { QueuePlaceRow } from './runProximity.ts';

export const DEFAULT_CLASS_NAME = 'your class';

interface ClassPaperRow {
  scores_on_paper?: boolean | null;
  trial?: { show?: { uses_device_scoring?: boolean | null } | null } | null;
}

/** True when the class is judged on paper: its own flag, else the show's device-scoring switch. */
export function isPaperClass(row: ClassPaperRow | null | undefined): boolean {
  if (!row) return false;
  if (row.scores_on_paper != null) return row.scores_on_paper;
  return row.trial?.show?.uses_device_scoring === false;
}

export async function fetchQueueAndClassName(supabase: SupabaseClient, classId: string) {
  const [{ data: entryRows, error: entriesError }, placesResult, { data: classRow }] =
    await Promise.all([
      // The class's entries, only to name each dog and find who watches it. Whether an entry is
      // in line, and where, is the places read below.
      supabase
        .from('entries')
        .select(
          'id, dog_id, armband, dog:dogs(call_name, owner:people!owner_id(auth_user_id), co_owner:people!co_owner_id(auth_user_id)), handler:people!handler_id(auth_user_id)'
        )
        .eq('class_id', classId)
        .is('deleted_at', null),
      supabase.rpc('entry_queue_places_for_classes', { p_class_ids: [classId] }),
      // MYK9-1970: paper = classes.scores_on_paper, else NOT shows.uses_device_scoring (the rule
      // entry_queue_places_for_classes applies, MYK9-1969). The trial and show ride along.
      supabase
        .from('classes')
        .select('name, scores_on_paper, trial:trials(show:shows(uses_device_scoring))')
        .eq('id', classId)
        .single(),
    ]);

  return {
    entryRows,
    entriesError,
    places: (placesResult.data ?? []) as QueuePlaceRow[],
    placesError: placesResult.error,
    // A failed name read only degrades the alert copy; it never blocks the send.
    className: (classRow as { name?: string } | null)?.name ?? DEFAULT_CLASS_NAME,
    onPaper: isPaperClass(classRow as ClassPaperRow | null),
  };
}
