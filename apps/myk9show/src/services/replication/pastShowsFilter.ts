/**
 * Which shows an unscoped first sync leaves out (MYK9-2913): completed shows.
 *
 * Trials, classes (and later judge assignments and armbands) are downloaded for every show a
 * user can see. A completed show is finished business, so a device loads it only when it is
 * opened. The exclusion has to be the same in three places or the sync engine reads the gap as
 * a partial or oversized replica and forces a full sync every pass: the server fetch, the
 * server row count, and the device's own scope (`filterLocalRows`). All three read ONE
 * `PastShowsFilter`, resolved once per sync pass.
 *
 * Fail-open: the filter is a list in the request URL, so past a size cap, or when the lookup
 * fails, there is no filter and everything downloads, as before. A scoped pass (a concrete
 * show or trial) is never filtered: that is how an opened show loads.
 */
import { logger } from '@myk9/core';
import { features } from '@/config/features';
import { supabase } from '@/services/database/supabaseClient';

/** Request URLs top out near 8 KB; 150 uuids is about 5.5 KB. */
export const MAX_PAST_SHOW_IDS = 150;
export const MAX_PAST_TRIAL_IDS = 150;
const CHUNK = 50;
const CACHE_MS = 30_000;

export interface PastShowsFilter {
  showIds: ReadonlySet<string>;
  trialIds: ReadonlySet<string>;
}

let cached: { at: number; value: Promise<Lookup> } | null = null;

/** `ok: false` is a failed lookup (retried at once); a null filter with `ok` is a settled answer. */
interface Lookup {
  ok: boolean;
  filter: PastShowsFilter | null;
}

export function resetPastShowsFilterCache(): void {
  cached = null;
}

async function lookup(): Promise<Lookup> {
  try {
    const shows = await supabase
      .from('shows')
      .select('id')
      .eq('status', 'completed')
      .limit(MAX_PAST_SHOW_IDS + 1);
    if (shows.error) throw new Error(shows.error.message);
    const showIds = (shows.data ?? []).map(row => String(row.id));
    if (showIds.length === 0 || showIds.length > MAX_PAST_SHOW_IDS) {
      return { ok: true, filter: null };
    }

    const trialIds: string[] = [];
    for (let i = 0; i < showIds.length; i += CHUNK) {
      const trials = await supabase
        .from('trials')
        .select('id')
        .in('show_id', showIds.slice(i, i + CHUNK))
        .limit(MAX_PAST_TRIAL_IDS + 1);
      if (trials.error) throw new Error(trials.error.message);
      trialIds.push(...(trials.data ?? []).map(row => String(row.id)));
    }
    if (trialIds.length > MAX_PAST_TRIAL_IDS) return { ok: true, filter: null };
    return { ok: true, filter: { showIds: new Set(showIds), trialIds: new Set(trialIds) } };
  } catch (error) {
    logger.warn('[past-shows] Lookup failed; downloading every show', 'replication', {
      message: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, filter: null };
  }
}

/**
 * The filter for an UNSCOPED pass, or null when nothing is left out (flag off, a scoped pass, no
 * completed shows, or the fail-open cases above).
 */
export function getPastShowsFilter(
  scopeValue: string | undefined
): Promise<PastShowsFilter | null> {
  if (!features.replicationSkipPastShows || scopeValue) return Promise.resolve(null);
  const now = Date.now();
  if (!cached || now - cached.at > CACHE_MS) {
    const value = lookup();
    cached = { at: now, value };
    // A failed lookup resolves null; do not pin that for the whole window.
    void value.then(result => {
      if (!result.ok && cached?.value === value) cached = null;
    });
  }
  return cached.value.then(result => result.filter);
}

/** Add `column NOT IN (...)` for each chunk; a null/empty set leaves the query alone. */
export function excludeIds<Q extends { not: (column: string, op: string, value: string) => Q }>(
  query: Q,
  column: string,
  ids: ReadonlySet<string> | undefined
): Q {
  if (!ids || ids.size === 0) return query;
  const all = [...ids];
  let next = query;
  for (let i = 0; i < all.length; i += CHUNK) {
    next = next.not(column, 'in', `(${all.slice(i, i + CHUNK).join(',')})`);
  }
  return next;
}

const EXCLUDED_KEY = 'myk9:pastShowsExcluded:';

function readExcluded(table: string): Set<string> {
  try {
    const raw = globalThis.localStorage?.getItem(EXCLUDED_KEY + table);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

/**
 * True when an id this table's last successful unscoped pass left out is now included (a show
 * reopened, the flag turned off, the lookup failed open). Its rows carry old timestamps, so the
 * incremental watermark would never fetch them: the caller runs ONE full sync, then commits.
 */
export function exclusionShrank(table: string, current: ReadonlySet<string> | undefined): boolean {
  for (const id of readExcluded(table)) if (!current?.has(id)) return true;
  return false;
}

/** Remember what a successful unscoped pass left out. */
export function commitExclusion(table: string, current: ReadonlySet<string> | undefined): void {
  try {
    if (!current || current.size === 0) globalThis.localStorage?.removeItem(EXCLUDED_KEY + table);
    else globalThis.localStorage?.setItem(EXCLUDED_KEY + table, JSON.stringify([...current]));
  } catch {
    // Storage blocked: the next pass cannot tell the exclusion shrank; the count check remains.
  }
}
