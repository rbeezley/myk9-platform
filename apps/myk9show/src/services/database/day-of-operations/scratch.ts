/**
 * Pull Queries
 *
 * Database queries for pull operations during day-of-show:
 * - Finding pullable entries (eligibility)
 * - Getting pulled entries
 *
 * Status transitions (day-of pull) live in `entries/lifecycle.ts`. There is no
 * pull-request queue: a pull is the exhibitor's own act (MYK9-632, MYK9-609).
 */

import { logQuery, createDatabaseError } from '../supabaseClient';
import { getReplicatedDayOfEntries } from './replicatedReadAdapter';

/**
 * Get entries eligible for pulling (accepted but not yet run)
 */
export const getPullableEntries = async (showId: string) => {
  const startTime = Date.now();

  try {
    const data = await getReplicatedDayOfEntries(showId, ['confirmed', 'checked-in'], 'run-order');

    const duration = Date.now() - startTime;
    logQuery('entries', 'get_pullable_entries', duration);

    return { data, error: null };
  } catch (error) {
    const duration = Date.now() - startTime;
    const dbError = createDatabaseError(error, 'entries', 'get_pullable_entries');
    logQuery('entries', 'get_pullable_entries', duration, dbError.message);
    return { data: [], error: dbError };
  }
};

/**
 * Get pulled entries for a show
 */
export const getPulledEntries = async (showId: string) => {
  const startTime = Date.now();

  try {
    const data = await getReplicatedDayOfEntries(showId, ['scratched'], 'updated-desc');

    const duration = Date.now() - startTime;
    logQuery('entries', 'get_pulled_entries', duration);

    return { data, error: null };
  } catch (error) {
    const duration = Date.now() - startTime;
    const dbError = createDatabaseError(error, 'entries', 'get_pulled_entries');
    logQuery('entries', 'get_pulled_entries', duration, dbError.message);
    return { data: [], error: dbError };
  }
};
