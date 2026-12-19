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
import { asBackgroundRead } from '@/services/database/requestScheduler/backgroundRead';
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

/**
 * One signal for a shared read: it aborts only when every pass that still wants the answer has
 * aborted, so one cancelled pass never cancels its siblings' read.
 */
function allAborted(signals: ReadonlyArray<AbortSignal | undefined>): AbortSignal | undefined {
  if (signals.some(signal => !signal)) return undefined;
  const live = signals as AbortSignal[];
  const controller = new AbortController();
  const check = (): void => {
    if (live.every(signal => signal.aborted)) controller.abort(abortReason(live[0]!));
  };
  live.forEach(signal => signal.addEventListener('abort', check, { once: true }));
  return controller.signal;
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
    // A pass that aborted while it waited has already stopped listening: leave it out.
    const live = reqs.filter(req => !req.signal?.aborted);
    if (live.length === 0) return reqs.map(() => 0);
    if (live.length === 1) {
      const only = live[0]!;
      let query = asBackgroundRead(
        supabase.from('classes').select('id', { count: 'exact', head: true })
      ).eq('trial_id', only.trialId);
      if (only.signal) query = query.abortSignal(only.signal);
      const { count, error } = await query;
      if (error) throw new Error(error.message);
      return reqs.map(req => (req === only ? (count ?? 0) : 0));
    }
    const trialIds = [...new Set(live.map(req => req.trialId))];
    const rows = await fetchKeysetPages({
      background: true,
      base: () => supabase.from('classes').select('id, trial_id'),
      cursor: 'id',
      signal: allAborted(live.map(req => req.signal)),
      scope: query => query.in('trial_id', trialIds),
    });
    const perTrial = new Map<string, number>();
    for (const row of rows as unknown as Array<{ trial_id: string }>) {
      perTrial.set(row.trial_id, (perTrial.get(row.trial_id) ?? 0) + 1);
    }
    return reqs.map(req => perTrial.get(req.trialId) ?? 0);
  }, othersRunning);

  const reader = createWindowBatcher<RowsRequest, ClassRow[]>(async reqs => {
    const live = reqs.filter(req => !req.signal?.aborted);
    if (live.length === 0) return reqs.map(() => []);
    if (live.length === 1) {
      const only = live[0]!;
      const rows = (await fetchKeysetPages({
        background: true,
        base: () => supabase.from('classes').select(selectColumns()),
        since: only.since,
        signal: only.signal,
        scope: query => query.eq('trial_id', only.trialId),
      })) as unknown as ClassRow[];
      return reqs.map(req => (req === only ? rows : []));
    }
    const trialIds = [...new Set(live.map(req => req.trialId))];
    // The oldest watermark among the passes still waiting, never an aborted pass's.
    const since = Math.min(...live.map(req => req.since));
    const rows = (await fetchKeysetPages({
      background: true,
      base: () => supabase.from('classes').select(selectColumns()),
      since,
      signal: allAborted(live.map(req => req.signal)),
      scope: query => query.in('trial_id', trialIds),
    })) as unknown as ClassRow[];
    // `>=`: the server compares at microseconds and a millisecond tie is a row the pass
    // already holds, which re-applying leaves unchanged; a `>` here could drop a newer row.
    return reqs.map(req =>
      rows.filter(row => row.trial_id === req.trialId && updatedAtMs(row) >= req.since)
    );
  }, othersRunning);

  return {
    // An aborted pass starts nothing: it is never queued, so its trial is never read for it.
    count: (trialId, signal) =>
      signal?.aborted
        ? Promise.reject(abortReason(signal))
        : unlessAborted(counter({ trialId, signal }), signal),
    rows: (trialId, since, signal) =>
      signal?.aborted
        ? Promise.reject(abortReason(signal))
        : unlessAborted(reader({ trialId, since, signal }), signal),
  };
}
