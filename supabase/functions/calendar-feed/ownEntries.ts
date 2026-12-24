// The subscriber's OWN entries in one show: dogs they own or co-own, plus runs
// they handle. The filtering is in the queries, not after them, because a
// calendar app repeats this read for as long as the exhibitor stays subscribed,
// and a whole-show read both cost too much and stopped at 1,000 rows (MYK9-3454).
// The function reads with the service role, so these filters are also what keeps
// one exhibitor's feed free of another's runs.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { readAllPages, type PageResult } from '../send-confirmation-email/pagedRead.ts';

/** Ids per `.in(...)`: keeps the request URL short for someone with many dogs. */
export const DOG_ID_CHUNK = 100;

// SCHEDULE ONLY. Every column here is something the exhibitor already sees
// on their own entry; nothing about money or standing.
const ENTRY_COLUMNS =
  'id, armband, dog:dogs!inner(call_name), class:classes!inner(id, name, start_time, estimated_duration, actual_start_time, actual_end_time, trial_id)';

export interface OwnEntry {
  id: string;
  armband: number | null;
  dog: { call_name: string | null } | null;
  class: {
    id: string;
    name: string | null;
    start_time: string | null;
    estimated_duration: number | null;
    actual_start_time: string | null;
    actual_end_time: string | null;
    trial_id: string;
  } | null;
}

/**
 * Throws on any failed read. An empty or partial answer would be served as a
 * calendar, and the subscriber's app would delete the events it left out.
 */
export async function readOwnEntries(
  supabase: SupabaseClient,
  userId: string,
  trialIds: string[]
): Promise<OwnEntry[]> {
  if (trialIds.length === 0) return [];

  // Ownership and handling live on people rows (`auth_user_id` is unique).
  const { data: person, error: personError } = await supabase
    .from('people')
    .select('id')
    .eq('auth_user_id', userId)
    .maybeSingle();
  if (personError) throw new Error(`person lookup: ${personError.message}`);
  const personId = (person as { id?: string } | null)?.id;
  if (!personId) return [];

  const dogs = await readAllPages<{ id: string }>(
    (from, to) =>
      supabase
        .from('dogs')
        .select('id')
        .or(`owner_id.eq.${personId},co_owner_id.eq.${personId}`)
        .order('id', { ascending: true })
        .range(from, to) as PromiseLike<PageResult<{ id: string }>>,
    'dog lookup'
  );

  const readEntries = (column: 'handler_id' | 'dog_id', ids: string[]) =>
    readAllPages<OwnEntry>(
      (from, to) =>
        supabase
          .from('entries')
          .select(ENTRY_COLUMNS)
          .in(column, ids)
          .in('class.trial_id', trialIds)
          .is('deleted_at', null)
          .not('entry_status', 'in', '("withdrawn","scratched","absent")')
          .order('id', { ascending: true })
          .range(from, to) as unknown as PromiseLike<PageResult<OwnEntry>>,
      'entry lookup'
    );

  const reads = [readEntries('handler_id', [personId])];
  for (let i = 0; i < dogs.length; i += DOG_ID_CHUNK) {
    const ids = dogs.slice(i, i + DOG_ID_CHUNK).map(dog => dog.id);
    reads.push(readEntries('dog_id', ids));
  }

  // An owner who also handles the dog matches twice; one run is one entry.
  const byId = new Map((await Promise.all(reads)).flat().map(entry => [entry.id, entry]));
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}
