import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface PersistenceFailure {
  /**
   * `timeout` is the harness's own read deadline, `transport` any other request
   * that never got an HTTP answer. Both read as status 0 from the SDK, which is
   * why the Dec 19 Micro run could not tell them apart (MYK9-3259).
   */
  kind: 'http' | 'transport' | 'timeout' | 'missing-count';
  status: number;
  entryCount: number;
  code?: string;
  shardIndex?: number;
}

/**
 * `verified`: every expected entry read back as scored. `mismatch`: the read
 * succeeded and some expected entries are not scored on the server, so a score
 * is really missing (or still queued on a device). `incomplete`: no read
 * succeeded, so persistence is unknown, which is not the same as lost.
 */
export type PersistenceVerificationStatus = 'verified' | 'mismatch' | 'incomplete';

export interface PersistenceAttempt {
  /** Milliseconds from the first attempt's start to this one's. */
  startedAfterMs: number;
  durationMs: number;
  outcome: 'ok' | PersistenceFailure['kind'];
  status: number;
  code?: string;
}

export interface PersistenceVerification {
  status: PersistenceVerificationStatus;
  expected: number;
  observed: number | null;
  /** Expected entries the server does not show as scored (capped, sorted). */
  missingEntryIds: string[];
  attempts: PersistenceAttempt[];
  shardIndex?: number;
}

export interface PersistenceObservation {
  count: number | null;
  /** Only the final failure, and only when verification is incomplete. */
  failures: PersistenceFailure[];
  verification: PersistenceVerification;
}

/**
 * One read is not evidence under load: in the Dec 19 Micro run every shard's single
 * 15 s read fell into the last half-minute of saturation (gateway 504s until about
 * 19:03:40 UTC) and all four aborted with status 0, while reads 20 s later answered
 * in milliseconds. Re-reading is safe (it never replays a scoring write) and the
 * whole budget stays near two minutes. These reads may outlast the platform sampler's
 * window; that does not change the platform verdict.
 *
 * Reading ids rather than a HEAD count is bounded by PostgREST max_rows (1000): a
 * shard writes at most ~164 scores today (20 rings x 8 dogs + corrections), and a
 * larger set is refused below rather than read short and reported as missing.
 */
export const PERSISTENCE_READ_TIMEOUT_MS = 15_000;
export const PERSISTENCE_RETRY_DELAYS_MS: readonly number[] = [5_000, 15_000, 30_000];
export const MISSING_ENTRY_ID_LIMIT = 50;
export const MAX_VERIFIED_IDS_PER_READ = 1_000;

export interface PersistenceReadOptions {
  retryDelaysMs?: readonly number[];
  timeoutMs?: number;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
}

export async function countPersistedScores(
  entryIds: readonly string[],
  options: PersistenceReadOptions = {}
): Promise<PersistenceObservation> {
  const expectedIds = [...new Set(entryIds)];
  if (expectedIds.length === 0) {
    return {
      count: 0,
      failures: [],
      verification: {
        status: 'verified',
        expected: 0,
        observed: 0,
        missingEntryIds: [],
        attempts: [],
      },
    };
  }
  if (expectedIds.length > MAX_VERIFIED_IDS_PER_READ) {
    throw new Error(
      `Persisted-score verification reads at most ${MAX_VERIFIED_IDS_PER_READ} entries per shard.`
    );
  }
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing Supabase persistence-verification credentials.');
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const retryDelaysMs = options.retryDelaysMs ?? PERSISTENCE_RETRY_DELAYS_MS;
  const timeoutMs = options.timeoutMs ?? PERSISTENCE_READ_TIMEOUT_MS;
  const sleep = options.sleep ?? delay;
  const now = options.now ?? Date.now;

  const attempts: PersistenceAttempt[] = [];
  const firstStartedAt = now();
  let lastFailure: PersistenceFailure | undefined;
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    if (attempt > 0) await sleep(retryDelaysMs[attempt - 1]);
    const startedAt = now();
    const result = await readScoredIds(client, expectedIds, timeoutMs);
    const durationMs = Math.max(0, now() - startedAt);
    const startedAfterMs = Math.max(0, startedAt - firstStartedAt);
    if ('scoredIds' in result) {
      attempts.push({ startedAfterMs, durationMs, outcome: 'ok', status: result.status });
      const scored = new Set(result.scoredIds);
      const missing = expectedIds.filter(id => !scored.has(id)).sort();
      const observed = expectedIds.length - missing.length;
      return {
        count: observed,
        failures: [],
        verification: {
          status: missing.length === 0 ? 'verified' : 'mismatch',
          expected: expectedIds.length,
          observed,
          missingEntryIds: missing.slice(0, MISSING_ENTRY_ID_LIMIT),
          attempts,
        },
      };
    }
    lastFailure = { ...result.failure, entryCount: expectedIds.length };
    attempts.push({
      startedAfterMs,
      durationMs,
      outcome: result.failure.kind,
      status: result.failure.status,
      ...(result.failure.code ? { code: result.failure.code } : {}),
    });
    if (!retryable(result.failure)) break;
  }
  return {
    count: null,
    failures: lastFailure ? [lastFailure] : [],
    verification: {
      status: 'incomplete',
      expected: expectedIds.length,
      observed: null,
      missingEntryIds: [],
      attempts,
    },
  };
}

type ReadResult =
  { scoredIds: string[]; status: number } | { failure: Omit<PersistenceFailure, 'entryCount'> };

async function readScoredIds(
  client: SupabaseClient,
  entryIds: readonly string[],
  timeoutMs: number
): Promise<ReadResult> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const { data, error, status } = await client
      .from('entries')
      .select('id')
      .in('id', [...entryIds])
      .eq('is_scored', true)
      // The SDK's own GET retries (1/2/4 s, and 503/520) would run on this attempt's
      // deadline and turn a transport error into a timeout; the harness owns retries.
      .retry(false)
      .abortSignal(signal);
    if (error || !Array.isArray(data)) {
      // Preserve status and a bounded code, never response bodies, URLs,
      // credentials, or an invented zero count.
      const code = error?.code;
      const kind: PersistenceFailure['kind'] = !error
        ? 'missing-count'
        : status > 0
          ? 'http'
          : signal.aborted
            ? 'timeout'
            : 'transport';
      return {
        failure: {
          kind,
          status,
          ...(code && /^[A-Z0-9_]{1,24}$/.test(code) ? { code } : {}),
        },
      };
    }
    const scoredIds: string[] = [];
    for (const row of data as unknown[]) {
      const id = (row as { id?: unknown } | null)?.id;
      if (typeof id === 'string') scoredIds.push(id);
    }
    return { scoredIds, status };
  } catch {
    return { failure: { kind: signal.aborted ? 'timeout' : 'transport', status: 0 } };
  }
}

/**
 * 4xx other than 408/429 will answer the same way again; everything else may clear,
 * including a 2xx whose body would not parse (a truncated answer from a proxy).
 */
function retryable(failure: Pick<PersistenceFailure, 'kind' | 'status'>): boolean {
  if (failure.kind !== 'http') return true;
  return (
    failure.status < 400 ||
    failure.status === 408 ||
    failure.status === 429 ||
    failure.status >= 500
  );
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}
