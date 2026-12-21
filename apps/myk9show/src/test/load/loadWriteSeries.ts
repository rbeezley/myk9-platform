import { createHash } from 'node:crypto';

/**
 * Method-aware request series (MYK9-3329). The historical counters
 * (`scoringWriteP95Ms`, `apiP95Ms`, `scoringWriteAttempts`) count every response
 * on the endpoint, so a CORS preflight (OPTIONS) or a 304 counts as a "save". They
 * stay as they are: the G9 and step thresholds read them. This series sits beside
 * them so a run can show the real save time. It holds no URLs, ids, tokens or
 * payloads; the replay check keeps only short digests, in memory.
 */
export const WRITE_SERIES_VERSION = 1;

export interface WriteSeriesObservation {
  version: typeof WRITE_SERIES_VERSION;
  /** Browser API responses that are not preflights or 304s. */
  apiResponses: number;
  apiP95Ms: number | null;
  /** Score saves: a POST to ringside_update_entry whose body arrived in full. */
  scoringSaves: number;
  scoringSaveP95Ms: number | null;
  /** Score-save responses that were not 2xx. */
  scoringSaveHttpErrors: number;
  /** Score saves cancelled or failed before any response headers arrived. */
  scoringSaveNoResponse: number;
  /** Score saves whose headers arrived but whose body did not. */
  scoringSaveIncompleteBody: number;
  /** Score saves with a payload not seen before in this shard. */
  scoringDistinctWrites: number;
  /** Score saves whose payload an earlier save already sent: a true replay. */
  scoringReplays: number;
  preflights: { total: number; api: number; scoring: number };
  /** 304 responses on any URL. Not failures, not work. */
  cacheResponses: number;
  /** Non-preflight, non-304 requests that ended in an outcome (response or failure). */
  requests: number;
  /** Of `requests`: HTTP errors plus requests that never got a response. */
  failedRequests: number;
}

export interface WriteSeriesSamples {
  apiResponseDurationsMs: readonly number[];
  scoringSaveDurationsMs: readonly number[];
}

interface Pending {
  durationMs: number;
  api: boolean;
  scoring: boolean;
  ok: boolean;
  payloadDigest?: string;
}

const SCORING_PATH = '/rpc/ringside_update_entry';

export function percentileOrNull(values: readonly number[], percentage: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil((percentage / 100) * sorted.length) - 1)];
}

export class WriteSeries {
  private readonly apiDurations: number[] = [];
  private readonly scoringDurations: number[] = [];
  /** Responses seen, waiting for their body to finish; keyed by request id. */
  private readonly pending = new Map<string, Pending>();
  private readonly payloadDigests = new Set<string>();
  private readonly counts = {
    scoringSaveHttpErrors: 0,
    scoringSaveNoResponse: 0,
    scoringSaveIncompleteBody: 0,
    scoringDistinctWrites: 0,
    scoringReplays: 0,
    preflightsTotal: 0,
    preflightsApi: 0,
    preflightsScoring: 0,
    cacheResponses: 0,
    requests: 0,
    failedRequests: 0,
  };

  /** Response headers arrived. The sample is committed when the body finishes. */
  response(input: {
    requestId: string;
    method: string;
    url: string;
    status: number;
    durationMs: number;
    postData?: string;
  }): void {
    const api = input.url.includes('/rest/v1/');
    const scoring = input.url.includes(SCORING_PATH);
    if (input.method.toUpperCase() === 'OPTIONS') {
      this.counts.preflightsTotal += 1;
      if (api) this.counts.preflightsApi += 1;
      if (scoring) this.counts.preflightsScoring += 1;
      return;
    }
    if (input.status === 304) {
      this.counts.cacheResponses += 1;
      return;
    }
    const scoringSave = scoring && input.method.toUpperCase() === 'POST';
    const ok = input.status >= 200 && input.status < 300;
    this.pending.set(input.requestId, {
      durationMs: input.durationMs,
      api,
      scoring: scoringSave,
      ok,
      ...(scoringSave && input.postData !== undefined
        ? { payloadDigest: createHash('sha1').update(input.postData).digest('base64').slice(0, 12) }
        : {}),
    });
  }

  /** Body finished. */
  finished(requestId: string): void {
    const response = this.pending.get(requestId);
    if (!response) return;
    this.pending.delete(requestId);
    this.counts.requests += 1;
    if (!response.ok) this.counts.failedRequests += 1;
    if (response.api) this.apiDurations.push(response.durationMs);
    if (!response.scoring) return;
    this.scoringDurations.push(response.durationMs);
    if (!response.ok) this.counts.scoringSaveHttpErrors += 1;
    if (response.payloadDigest === undefined) return;
    if (this.payloadDigests.has(response.payloadDigest)) this.counts.scoringReplays += 1;
    else {
      this.payloadDigests.add(response.payloadDigest);
      this.counts.scoringDistinctWrites += 1;
    }
  }

  /**
   * The request failed or was cancelled. `hadResponse` is true when its headers
   * already arrived (the body never did). `method`/`url` are the request's own.
   */
  failed(input: { requestId: string; method: string; url: string; hadResponse: boolean }): void {
    const response = this.pending.get(input.requestId);
    this.pending.delete(input.requestId);
    if (input.method.toUpperCase() === 'OPTIONS') return;
    this.counts.requests += 1;
    this.counts.failedRequests += 1;
    const scoringSave = input.url.includes(SCORING_PATH) && input.method.toUpperCase() === 'POST';
    if (!scoringSave) return;
    if (response || input.hadResponse) this.counts.scoringSaveIncompleteBody += 1;
    else this.counts.scoringSaveNoResponse += 1;
  }

  samples(): WriteSeriesSamples {
    return {
      apiResponseDurationsMs: [...this.apiDurations],
      scoringSaveDurationsMs: [...this.scoringDurations],
    };
  }

  observation(): WriteSeriesObservation {
    // A response whose body never finished by the end is incomplete, not a success.
    let stillPending = 0;
    for (const response of this.pending.values()) if (response.scoring) stillPending += 1;
    const unfinished = this.pending.size;
    return buildWriteSeriesObservation({
      samples: this.samples(),
      ...this.counts,
      scoringSaveIncompleteBody: this.counts.scoringSaveIncompleteBody + stillPending,
      requests: this.counts.requests + unfinished,
      failedRequests: this.counts.failedRequests + unfinished,
    });
  }
}

interface SeriesTotals {
  samples: WriteSeriesSamples;
  scoringSaveHttpErrors: number;
  scoringSaveNoResponse: number;
  scoringSaveIncompleteBody: number;
  scoringDistinctWrites: number;
  scoringReplays: number;
  preflightsTotal: number;
  preflightsApi: number;
  preflightsScoring: number;
  cacheResponses: number;
  requests: number;
  failedRequests: number;
}

export function buildWriteSeriesObservation(totals: SeriesTotals): WriteSeriesObservation {
  return {
    version: WRITE_SERIES_VERSION,
    apiResponses: totals.samples.apiResponseDurationsMs.length,
    apiP95Ms: percentileOrNull(totals.samples.apiResponseDurationsMs, 95),
    scoringSaves: totals.samples.scoringSaveDurationsMs.length,
    scoringSaveP95Ms: percentileOrNull(totals.samples.scoringSaveDurationsMs, 95),
    scoringSaveHttpErrors: totals.scoringSaveHttpErrors,
    scoringSaveNoResponse: totals.scoringSaveNoResponse,
    scoringSaveIncompleteBody: totals.scoringSaveIncompleteBody,
    scoringDistinctWrites: totals.scoringDistinctWrites,
    scoringReplays: totals.scoringReplays,
    preflights: {
      total: totals.preflightsTotal,
      api: totals.preflightsApi,
      scoring: totals.preflightsScoring,
    },
    cacheResponses: totals.cacheResponses,
    requests: totals.requests,
    failedRequests: totals.failedRequests,
  };
}

/**
 * Merge shard series. Absent on any shard means absent overall: a shard with no
 * series must not read as zero saves (missing is never success).
 */
export function mergeWriteSeries(
  parts: ReadonlyArray<{ observation?: WriteSeriesObservation; samples?: WriteSeriesSamples }>
): WriteSeriesObservation | undefined {
  if (parts.length === 0) return undefined;
  const observations: WriteSeriesObservation[] = [];
  const apiDurations: number[] = [];
  const scoringDurations: number[] = [];
  for (const part of parts) {
    if (!part.observation || !part.samples) return undefined;
    observations.push(part.observation);
    apiDurations.push(...part.samples.apiResponseDurationsMs);
    scoringDurations.push(...part.samples.scoringSaveDurationsMs);
  }
  const sum = (pick: (o: WriteSeriesObservation) => number): number =>
    observations.reduce((total, o) => total + pick(o), 0);
  return buildWriteSeriesObservation({
    samples: { apiResponseDurationsMs: apiDurations, scoringSaveDurationsMs: scoringDurations },
    scoringSaveHttpErrors: sum(o => o.scoringSaveHttpErrors),
    scoringSaveNoResponse: sum(o => o.scoringSaveNoResponse),
    scoringSaveIncompleteBody: sum(o => o.scoringSaveIncompleteBody),
    scoringDistinctWrites: sum(o => o.scoringDistinctWrites),
    scoringReplays: sum(o => o.scoringReplays),
    preflightsTotal: sum(o => o.preflights.total),
    preflightsApi: sum(o => o.preflights.api),
    preflightsScoring: sum(o => o.preflights.scoring),
    cacheResponses: sum(o => o.cacheResponses),
    requests: sum(o => o.requests),
    failedRequests: sum(o => o.failedRequests),
  });
}

export function describeWriteSeries(series: WriteSeriesObservation | undefined): string {
  if (!series) return 'missing';
  const ms = (value: number | null): string =>
    value === null ? 'missing' : `${Math.round(value)} ms`;
  return `saves ${series.scoringSaves} (p95 ${ms(series.scoringSaveP95Ms)}), API p95 ${ms(series.apiP95Ms)}, preflights ${series.preflights.total} (scoring ${series.preflights.scoring}), 304s ${series.cacheResponses}, save HTTP errors/no response/incomplete ${series.scoringSaveHttpErrors}/${series.scoringSaveNoResponse}/${series.scoringSaveIncompleteBody}, distinct/replayed ${series.scoringDistinctWrites}/${series.scoringReplays}, failed/total ${series.failedRequests}/${series.requests}`;
}
