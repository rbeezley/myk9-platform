import { replicatedDogsTable } from '@/services/replication/ReplicatedDogsTable';
import { selectOwnedDogIds } from '@/utils/dogOwnership';

// MYK9-3261: `is_own_entry` is computed inside view_authenticated_entry_results, so filtering on it
// alone makes Postgres build the view row for every entry the caller may see before keeping their
// own. `handler_id` and `dog_id` are plain entries columns the planner pushes down, so this
// pre-filter (the two arms is_own_entry is made of: handler is me, or I own the dog) keeps the
// read proportional to the caller's own entries. `is_own_entry = true` stays on the query as the
// exact check. Owned dogs come from the device copy (no extra request); a dog the device has not
// synced yet is still caught through its entry's handler, which is the person who entered it.
const MAX_OWNED_DOGS_IN_FILTER = 150;

/**
 * PostgREST `or` expression selecting the caller's own entries, or null when the narrowing
 * cannot be built safely (no person id, device copy unreadable, too many dogs for a URL). Null
 * means "read the way it always did": slower, never wrong.
 */
export async function buildOwnEntryPrefilter(personId: string): Promise<string | null> {
  if (!personId) return null;
  let ownedDogIds: string[];
  try {
    ownedDogIds = [...selectOwnedDogIds(await replicatedDogsTable.getAllDogs(), personId)];
  } catch {
    return null;
  }
  if (ownedDogIds.length > MAX_OWNED_DOGS_IN_FILTER) return null;
  const arms = [`handler_id.eq.${personId}`];
  if (ownedDogIds.length > 0) arms.push(`dog_id.in.(${ownedDogIds.join(',')})`);
  return arms.join(',');
}
