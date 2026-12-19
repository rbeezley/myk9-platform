import { asBackgroundRead } from '@/services/database/requestScheduler/backgroundRead';
import { abortReason } from '@myk9/replication';
import { POSTGREST_MAX_ROWS } from './postgrestMaxRows';
import { pageEndsRead } from './pagerServerLimit';

/**
 * MYK9-2252: one keyset pager for replicated tables whose adapter used to fetch
 * everything in a single request. PostgREST returns at most `max_rows` rows, so
 * an unpaged fetch returned the OLDEST 1,000 rows by `updated_at`, the watermark
 * never moved and the newest rows never arrived while every sync reported success.
 *
 * Paging is keyset on (`updated_at`, `id`), never offset: rows written during the
 * sync cannot be skipped or repeated, and `id` breaks the tie between rows that
 * share one `updated_at` (classes cloned in one statement do), which a cursor on
 * the timestamp alone would skip at a page boundary. Modelled on the entries
 * pager in ReplicatedEntriesTable.
 */

export interface KeysetRow {
  id?: unknown;
  updated_at?: unknown;
}

interface PageResult {
  data: unknown[] | null;
  error: { message: string } | null;
}

/** The PostgREST builder methods the pager calls; the Supabase builders satisfy it. */
export interface KeysetQuery<Q> {
  gt(column: string, value: string): Q;
  or(filters: string): Q;
  order(column: string, options: { ascending: boolean }): Q;
  range(from: number, to: number): PromiseLike<PageResult>;
  /** Present on the Supabase builders; releases the request when a sync is cancelled. */
  abortSignal?(signal: AbortSignal): Q;
}

export interface FetchKeysetPagesOptions<Q extends KeysetQuery<Q>> {
  /** Starts a fresh query: select plus the filters that do not depend on the page. */
  base: () => Q;
  /** Rows strictly newer than this (ms epoch) on the first page. Ignored by `cursor: 'id'`. */
  since?: number;
  /**
   * `'updated_at_id'` (default): keyset on (`updated_at`, `id`), for incremental syncs.
   * `'id'`: keyset on `id` alone, for a full read of a table whose `updated_at` is
   * nullable (`people`): a null never matches a cursor comparison, so the timestamp
   * cursor would drop such a row or throw on it (MYK9-2253).
   */
  cursor?: 'updated_at_id' | 'id';
  /** Applied after ordering on every page (scope filters). */
  scope?: (query: Q) => Q;
  /** Rows per request; defaults to PostgREST's `max_rows`. */
  pageSize?: number;
  /** A cancelled sync stops paging and releases the in-flight request. */
  signal?: AbortSignal | undefined;
  /** Prefix for the thrown error message. */
  errorPrefix?: string;
  /** A sync pass nobody waits on: queued behind screen reads (MYK9-3224). Default: a screen read. */
  background?: boolean;
}

/**
 * Reads every row newer than `since` (callers cast to their row type), oldest
 * first. An EMPTY page ends the read (MYK9-2252), and so does a page shorter than a
 * server limit already observed (MYK9-3019, `pagerServerLimit`): the hosted
 * `max_rows` may be lower than `pageSize`, so otherwise a short page proves nothing. A page
 * whose last row has no cursor values throws: returning it would be a silent short read.
 */
export async function fetchKeysetPages<Q extends KeysetQuery<Q>>({
  base,
  since = 0,
  cursor = 'updated_at_id',
  scope,
  pageSize = POSTGREST_MAX_ROWS,
  signal,
  errorPrefix = 'Supabase query failed',
  background = false,
}: FetchKeysetPagesOptions<Q>): Promise<KeysetRow[]> {
  const rows: KeysetRow[] = [];
  let cursorUpdatedAt: string | null = null;
  let cursorId: string | null = null;
  let previousPageLength = 0;

  for (;;) {
    if (signal?.aborted) throw abortReason(signal);
    let query = base();
    if (background) query = asBackgroundRead(query);
    if (cursor === 'id') {
      if (cursorId) query = query.gt('id', cursorId);
      query = query.order('id', { ascending: true });
    } else if (cursorUpdatedAt && cursorId && typeof query.or === 'function') {
      query = query.or(
        `updated_at.gt.${cursorUpdatedAt},and(updated_at.eq.${cursorUpdatedAt},id.gt.${cursorId})`
      );
    } else {
      query = query.gt('updated_at', new Date(since).toISOString());
    }
    if (cursor !== 'id') {
      query = query.order('updated_at', { ascending: true });
      // The guards keep thin test doubles (a chain that ends at the first `order`)
      // working, exactly as the entries pager does; the real builders have both.
      if (typeof query.order === 'function') query = query.order('id', { ascending: true });
    }
    if (scope) query = scope(query);
    if (signal && typeof query.abortSignal === 'function') query = query.abortSignal(signal);

    const response =
      typeof query.range === 'function'
        ? await query.range(0, pageSize - 1)
        : await (query as unknown as PromiseLike<PageResult>);
    if (response.error) throw new Error(`${errorPrefix}: ${response.error.message}`);

    const pageRows = (response.data ?? []) as KeysetRow[];
    // An empty page ends the read. A short page ends it only when it is shorter
    // than a limit this server has shown (MYK9-3019): otherwise it can be the
    // server's `max_rows` being lower than `pageSize`, with more rows behind it.
    if (pageRows.length === 0) return rows;

    const lastRow = pageRows[pageRows.length - 1];
    if (!lastRow?.id || (cursor !== 'id' && !lastRow.updated_at)) {
      throw new Error(`${errorPrefix}: a page ended on a row without id or updated_at`);
    }
    // A correct server returns rows strictly after the cursor. A page that ends on the
    // row the cursor already sits on is the server ignoring it: stop, never loop.
    if (
      String(lastRow.id) === cursorId &&
      (cursor === 'id' || String(lastRow.updated_at) === cursorUpdatedAt)
    ) {
      return rows;
    }
    rows.push(...pageRows);
    if (pageEndsRead(previousPageLength, pageRows.length, pageSize)) return rows;
    previousPageLength = pageRows.length;
    cursorUpdatedAt = cursor === 'id' ? null : String(lastRow.updated_at);
    cursorId = String(lastRow.id);
  }
}
