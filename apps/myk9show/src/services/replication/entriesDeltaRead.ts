import { logger } from '@myk9/core';
import { features } from '@/config/features';
import { supabase } from './supabaseBackground';

export const ENTRY_RESULTS_DELTA_RPC = 'entry_results_delta';

/** Set for the rest of the session once the server says it has no such function. */
let missingOnServer = false;
let warned = false;

export interface EntriesDeltaCursor {
  updatedAt: string;
  id: string;
}

interface EntriesDeltaPage {
  showId: string;
  since: number;
  cursor: EntriesDeltaCursor | null;
  limit: number;
  signal?: AbortSignal;
}

/** One page of an incremental entries read, or why the view must be read instead. */
export type EntriesDeltaResult =
  { kind: 'rows'; rows: Record<string, unknown>[] } | { kind: 'use-view' };

/** Whether this pass may ask for the delta at all: a full sync keeps the plain view read. */
export function canReadEntriesDelta(since: number, forceFullSync: boolean | undefined): boolean {
  return features.replicationEntryResultsDelta && !missingOnServer && !forceFullSync && since > 0;
}

function isMissingFunction(error: { code?: string; message?: string }): boolean {
  // PostgREST: PGRST202 (not in the schema cache); Postgres: 42883 (undefined_function).
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    /could not find the function/i.test(error.message ?? '')
  );
}

function warnOnce(message: string): void {
  if (warned) return;
  warned = true;
  logger.warn('Entries delta read unavailable; reading the results view', 'replication', {
    message,
  });
}

/**
 * MYK9-3264: one page of the incremental entries read through `entry_results_delta`, which builds
 * the results view only for the entries that moved (the view alone builds every entry of the show
 * before its `updated_at` filter applies). The rows are exactly what the view's own delta returns,
 * with the same keyset, so the caller pages and applies them as before.
 *
 * A server without the function, or an answer that is not a row array, sends the caller back to
 * the view (a missing function is remembered for the session). A cancelled sync is rethrown, and
 * any other server error is thrown like the view read's, so a failing server is not asked twice.
 */
export async function readEntriesDeltaPage(params: EntriesDeltaPage): Promise<EntriesDeltaResult> {
  const { showId, since, cursor, limit, signal } = params;
  try {
    let request = supabase.rpc(ENTRY_RESULTS_DELTA_RPC, {
      p_show_id: showId,
      p_since: new Date(since).toISOString(),
      ...(cursor ? { p_after_updated_at: cursor.updatedAt, p_after_id: cursor.id } : {}),
      p_limit: limit,
    });
    if (signal) request = request.abortSignal(signal);
    const { data, error } = await request;
    if (error) {
      if (isMissingFunction(error)) {
        missingOnServer = true;
        warnOnce(error.message);
        return { kind: 'use-view' };
      }
      throw new Error(`Entries refresh failed: ${error.message}`);
    }
    if (!Array.isArray(data)) {
      warnOnce('unexpected answer');
      return { kind: 'use-view' };
    }
    return { kind: 'rows', rows: data as Record<string, unknown>[] };
  } catch (error) {
    if (
      signal?.aborted ||
      (error instanceof Error && error.message.startsWith('Entries refresh failed'))
    ) {
      throw error;
    }
    warnOnce(error instanceof Error ? error.message : String(error));
    return { kind: 'use-view' };
  }
}

/** Test seam: forget what the session learned about the server. */
export function resetEntriesDeltaState(): void {
  missingOnServer = false;
  warned = false;
}
