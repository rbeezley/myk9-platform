import { supabase } from '../supabaseClient';
import { chunk, ID_CHUNK_SIZE } from '@/utils/chunkIds';
import type { Database } from '@/types/supabase';

type ShowVisibilityRow = Database['public']['Tables']['show_visibility_settings']['Row'];

/** One show's settings row, in the shape of a PostgREST `maybeSingle()` result. */
export interface ShowSettingsRowResult {
  data: ShowVisibilityRow | null;
  error: unknown;
  status: number | null;
}

type Pending = { showId: string; resolve: (result: ShowSettingsRowResult) => void };

let pending: Pending[] = [];

/**
 * MYK9-3252: read a show's `show_visibility_settings` row (`select=*`). Every caller in the same
 * tick shares one `.in('show_id', …)` request, so My Shows reads all its shows' rows at once
 * instead of one request per show, and the two settings hooks (`useShowSettings`,
 * `useVisibilitySettings`) share the request when they mount together.
 *
 * Only the request is shared; React Query stays the only settled cache, so each hook's own key
 * and its invalidation on settings writes work as before. A failed request answers every show in
 * it with that error (and its status), exactly as a single read would have.
 */
export function readShowSettingsRow(showId: string): Promise<ShowSettingsRowResult> {
  return new Promise(resolve => {
    pending.push({ showId, resolve });
    if (pending.length !== 1) return;
    queueMicrotask(() => {
      const batch = pending;
      pending = [];
      const showIds = [...new Set(batch.map(item => item.showId))];
      for (const ids of chunk(showIds, ID_CHUNK_SIZE)) {
        void readChunk(
          ids,
          batch.filter(item => ids.includes(item.showId))
        );
      }
    });
  });
}

async function readChunk(showIds: string[], waiting: Pending[]): Promise<void> {
  let result: ShowSettingsRowResult & { rows: ShowVisibilityRow[] };
  try {
    const response = await supabase
      .from('show_visibility_settings')
      .select('*')
      .in('show_id', showIds);
    result = {
      data: null,
      rows: response.data ?? [],
      error: response.error,
      status: response.status,
    };
  } catch (error) {
    result = { data: null, rows: [], error, status: null };
  }
  const byShow = new Map(result.rows.map(row => [row.show_id, row]));
  for (const item of waiting) {
    item.resolve(
      result.error
        ? { data: null, error: result.error, status: result.status }
        : { data: byShow.get(item.showId) ?? null, error: null, status: result.status }
    );
  }
}
