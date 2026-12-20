import { supabase } from '../supabaseClient';

// MYK9-3261: `is_own_entry` is computed inside view_authenticated_entry_results, so filtering on it
// alone makes Postgres build the view row for every entry the caller may see before keeping their
// own. `handler_id` and `dog_id` are plain entries columns the planner pushes down, so this
// pre-filter (the two arms is_own_entry is made of: handler is me, or I own the dog) keeps the
// read proportional to the caller's own entries. `is_own_entry = true` stays on the query as the
// exact check.
//
// The owned dogs are read from the server, not the device copy: a cold or stale device copy
// would silently drop entries the caller owns through a dog someone else handles, and this read
// is the online authoritative one (the device copy is its fallback, never its filter). The read
// is one indexed lookup (dogs.owner_id) of ids only.
const MAX_OWNED_DOGS_IN_FILTER = 150;
// The lookup is an optimisation: a slow one gives up and the read goes unfiltered.
const OWNED_DOGS_LOOKUP_TIMEOUT_MS = 5000;

/**
 * PostgREST `or` expression selecting the caller's own entries, or null when the narrowing
 * cannot be built safely (no person id, dog read failed, too many dogs for a URL). Null means
 * "read the way it always did": slower, never wrong.
 */
export async function buildOwnEntryPrefilter(
  personId: string,
  signal: AbortSignal
): Promise<string | null> {
  if (!personId) return null;
  let rows: { id: string }[] | null;
  try {
    const response = await supabase
      .from('dogs')
      .select('id')
      .eq('owner_id', personId)
      .limit(MAX_OWNED_DOGS_IN_FILTER + 1)
      .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(OWNED_DOGS_LOOKUP_TIMEOUT_MS)]));
    if (response.error) return null;
    rows = response.data;
  } catch {
    return null;
  }
  if (!rows || rows.length > MAX_OWNED_DOGS_IN_FILTER) return null;
  const arms = [`handler_id.eq.${personId}`];
  if (rows.length > 0) arms.push(`dog_id.in.(${rows.map(d => d.id).join(',')})`);
  return arms.join(',');
}
