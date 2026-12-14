/**
 * Reads every club id the current session can see, for the clubs visibility
 * prune (MYK9-2252, MYK9-2168). Returns null on any failure or a partial read,
 * so the caller prunes nothing.
 */
import { isProvablyLastPage, notePageHadMoreBehindIt } from './pagerServerLimit';
import { logger } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { POSTGREST_MAX_ROWS } from './postgrestMaxRows';

export async function readVisibleClubIds(
  tableName: string,
  signal?: AbortSignal
): Promise<Set<string> | null> {
  let countQuery = supabase.from('clubs').select('id', { count: 'exact', head: true });
  if (signal) countQuery = countQuery.abortSignal(signal);
  const { count, error: countError } = await countQuery.is('deleted_at', null);
  if (countError || count == null) {
    // Any fetch failure → prune nothing. Pruning against a partial/absent
    // set could wipe rows that are still perfectly visible.
    return null;
  }

  // MYK9-2252: the visible ids are paged by keyset on `id` until an empty page,
  // so a set past one response (or a hosted max_rows below 1,000) is read whole.
  const liveIds = new Set<string>();
  let lastId: string | undefined;
  let previousPageLength = 0;
  for (;;) {
    let idsQuery = supabase.from('clubs').select('id');
    if (signal) idsQuery = idsQuery.abortSignal(signal);
    idsQuery = idsQuery.is('deleted_at', null);
    if (lastId !== undefined) idsQuery = idsQuery.gt('id', lastId);
    const { data, error } = await idsQuery
      .order('id', { ascending: true })
      .limit(POSTGREST_MAX_ROWS);
    if (error || !data) return null;
    if (data.length === 0) break;
    if (previousPageLength > 0) notePageHadMoreBehindIt(previousPageLength);
    for (const row of data) liveIds.add(String((row as { id: string }).id));
    const pageLastId = String((data[data.length - 1] as { id: string }).id);
    // A page ending on the id the cursor already sits on means the server ignored it;
    // the count check below then refuses to prune against whatever was read.
    if (pageLastId === lastId) break;
    // A page shorter than a server limit already observed is the last (MYK9-3019).
    if (isProvablyLastPage(data.length)) break;
    previousPageLength = data.length;
    lastId = pageLastId;
  }

  // A set smaller than the server's count is partial: pruning against it would
  // wipe every still-visible club that was not read. (Clubs added during the read
  // only make the set larger, which is safe.) The count column is named, never
  // `*`: see the count-column LESSON (docs/lessons/README.md#postgrest-count-column).
  if (liveIds.size < count) {
    logger.warn(
      `[${tableName}] reconcileVisibility: read ${liveIds.size} of ${count} ids, skipping prune`
    );
    return null;
  }
  return liveIds;
}
