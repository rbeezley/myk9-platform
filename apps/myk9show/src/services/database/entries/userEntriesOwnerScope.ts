import { anySignal, timeoutSignal } from '@/lib/abortSignals';
import { supabase } from '../supabaseClient';

// MYK9-3261: `is_own_entry` is computed inside view_authenticated_entry_results, so filtering on it
// alone makes Postgres build the view row for every entry the caller may see before keeping their
// own. `handler_id` and `dog_id` are plain entries columns the planner pushes down, so this
// pre-filter (the two arms is_own_entry is made of: handler is me, or I own the dog) keeps the
// read proportional to the caller's own entries. `is_own_entry = true` stays on the query as the
// exact check.
//
// The owned dogs come from get_my_owned_dog_ids(), which includes soft-deleted dogs: a plain dogs
// read hides them (RLS), but is_own_entry still matches them, and those tombstoned entries stay in
// My Entries so cancelled-show payments reconcile. The device copy is not used: a cold or stale
// copy would drop entries the caller owns through a dog someone else handles. Until the function
// is deployed the call errors and the read goes unfiltered (the old shape), so ship order is safe.
const MAX_OWNED_DOGS_IN_FILTER = 150;
// The lookup is an optimisation: a slow one gives up and the read goes unfiltered.
const OWNED_DOGS_LOOKUP_TIMEOUT_MS = 5000;

/**
 * PostgREST `or` expression selecting the caller's own entries, or null when the narrowing
 * cannot be built safely (lookup failed or timed out, no person row, too many dogs for a URL).
 * Null means "read the way it always did": slower, never wrong. The person id comes from the
 * same server call as the dog ids, never from the cached identity, which can lag a person merge.
 */
export async function buildOwnEntryPrefilter(signal: AbortSignal): Promise<string | null> {
  let rows: { person_id: string; dog_id: string | null }[] | null;
  try {
    const response = await supabase
      .rpc('get_my_owned_dog_ids')
      .limit(MAX_OWNED_DOGS_IN_FILTER + 1)
      .abortSignal(anySignal([signal, timeoutSignal(OWNED_DOGS_LOOKUP_TIMEOUT_MS)]));
    if (response.error) return null;
    rows = response.data ?? null;
  } catch {
    return null;
  }
  const personId = rows?.[0]?.person_id;
  if (!rows || !personId || rows.length > MAX_OWNED_DOGS_IN_FILTER) return null;
  const dogIds = rows.flatMap(row => (row.dog_id ? [row.dog_id] : []));
  const arms = [`handler_id.eq.${personId}`];
  if (dogIds.length > 0) arms.push(`dog_id.in.(${dogIds.join(',')})`);
  return arms.join(',');
}
