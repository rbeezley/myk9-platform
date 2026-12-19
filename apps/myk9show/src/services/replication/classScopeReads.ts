/**
 * MYK9-3232: the per-trial class reads of passes that run together, sent as one.
 *
 * A show's classes sync one trial at a time, so a cold device sent a count and a paged read per
 * trial (about 30 requests for ten trials). Passes that start together now share one paged read
 * over `trial_id in (...)`, and one rows-only read that counts per trial instead of one HEAD
 * each. Each pass still gets exactly what it would have read alone: the shared read starts at the
 * oldest watermark in the batch and each pass keeps only its own trial's rows newer than its own.
 * A lone pass sends the same single-trial requests as before.
 */
import { abortReason } from '@myk9/replication';
import { supabase } from '@/services/database/supabaseClient';
import { fetchKeysetPages } from './keysetPager';
import type { ClassRow } from './replicatedClassRow';
import { createWindowBatcher } from './windowBatcher';

interface CountRequest {
  trialId: string;
  signal?: AbortSignal | undefined;
}
interface RowsRequest extends CountRequest {
  since: number;
}

/** Rejects when `signal` aborts; the shared read it waits on carries on for the other passes. */
function unlessAborted<T>(read: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return read;
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(abortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    read.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

const updatedAtMs = (row: { updated_at?: unknown }): number => Date.parse(String(row.updated_at));

export interface ClassScopeReads {
  /** The rows visible in one trial, as `select count(*)` would answer. */
  count(trialId: string, signal?: AbortSignal): Promise<number>;
  /** The trial's class rows newer than `since` (ms), oldest first. */
  rows(trialId: string, since: number, signal?: AbortSignal): Promise<ClassRow[]>;
}

/**
 * `selectColumns` is passed in, not imported: the class row module reaches the classes table
 * singleton, which builds these reads when it loads.
 */
export function createClassScopeReads(
  othersRunning: () => boolean,
  selectColumns: () => string
): ClassScopeReads {
  const counter = createWindowBatcher<CountRequest, number>(async reqs => {
    if (reqs.length === 1) {
      const only = reqs[0]!;
      let query = supabase
        .from('classes')
        .select('id', { count: 'exact', head: true })
        .eq('trial_id', only.trialId);
      if (only.signal) query = query.abortSignal(only.signal);
      const { count, error } = await query;
      if (error) throw new Error(error.message);
      return [count ?? 0];
    }
    const trialIds = [...new Set(reqs.map(req => req.trialId))];
    const rows = await fetchKeysetPages({
      base: () => supabase.from('classes').select('id, trial_id'),
      cursor: 'id',
      scope: query => query.in('trial_id', trialIds),
    });
    const perTrial = new Map<string, number>();
    for (const row of rows as unknown as Array<{ trial_id: string }>) {
      perTrial.set(row.trial_id, (perTrial.get(row.trial_id) ?? 0) + 1);
    }
    return reqs.map(req => perTrial.get(req.trialId) ?? 0);
  }, othersRunning);

  const reader = createWindowBatcher<RowsRequest, ClassRow[]>(async reqs => {
    if (reqs.length === 1) {
      const only = reqs[0]!;
      return [
        (await fetchKeysetPages({
          base: () => supabase.from('classes').select(selectColumns()),
          since: only.since,
          signal: only.signal,
          scope: query => query.eq('trial_id', only.trialId),
        })) as unknown as ClassRow[],
      ];
    }
    const trialIds = [...new Set(reqs.map(req => req.trialId))];
    const since = Math.min(...reqs.map(req => req.since));
    const rows = (await fetchKeysetPages({
      base: () => supabase.from('classes').select(selectColumns()),
      since,
      scope: query => query.in('trial_id', trialIds),
    })) as unknown as ClassRow[];
    // `>=`: the server compares at microseconds and a millisecond tie is a row the pass
    // already holds, which re-applying leaves unchanged; a `>` here could drop a newer row.
    return reqs.map(req =>
      rows.filter(row => row.trial_id === req.trialId && updatedAtMs(row) >= req.since)
    );
  }, othersRunning);

  return {
    count: (trialId, signal) => unlessAborted(counter({ trialId, signal }), signal),
    rows: (trialId, since, signal) => unlessAborted(reader({ trialId, since, signal }), signal),
  };
}
