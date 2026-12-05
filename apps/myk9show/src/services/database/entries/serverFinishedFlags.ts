import { loadServerFlaggedEntryIds } from './serverHeldFlags';

/**
 * MYK9-2786: the server's finished verdict (`is_finished`) on rows from an online `entries` read.
 *
 * The replicated rows carry `is_finished` from the entry-results view; the online fallback reads
 * `public.entries`, which cannot (the flag is computed by the view), so it asks the view for the
 * finished ids alone. The flag says only that the dog is done, never which outcome, so it is
 * readable while the result is withheld. It fails open: a failed lookup, including against a
 * database the column has not reached yet, marks nothing finished, which is today's behaviour.
 */
export async function stampServerFinishedFlags<T extends { id?: unknown; show_id?: unknown }>(
  rows: T[]
): Promise<T[]> {
  const showIds = [
    ...new Set(rows.map(row => row.show_id).filter((id): id is string => typeof id === 'string')),
  ];
  const finished = await loadServerFlaggedEntryIds(showIds, 'is_finished', 'select_finished_ids');
  if (finished.size === 0) return rows;
  return rows.map(row => (finished.has(String(row.id)) ? { ...row, is_finished: true } : row));
}

/** `stampServerFinishedFlags` over a `{ data, error }` read result. */
export async function withServerFinishedFlags<
  R extends { data: Array<{ id?: unknown; show_id?: unknown }> | null; error: unknown },
>(read: Promise<R>): Promise<R> {
  const result = await read;
  if (!result.data || result.data.length === 0) return result;
  return { ...result, data: await stampServerFinishedFlags(result.data) };
}
