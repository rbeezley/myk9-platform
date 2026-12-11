/**
 * Query-speed math for the /admin/health "Query speed" card (MYK9-2932).
 *
 * The database keeps cumulative counters (calls, total time) since its last stats reset, so a
 * lifetime mean barely moves after a fix. Each night stores the counters; the speed of one night
 * is the DIFFERENCE between two consecutive snapshots: delta total time / delta calls.
 */

/** One stored row of `query_speed_snapshots`. */
export interface QuerySpeedRow {
  queryid: string;
  userid: number;
  toplevel: boolean;
  captured_at: string;
  label: string;
  calls: number;
  total_exec_time_ms: number;
  stats_since: string;
}

/** The calls between two consecutive snapshots of one query (all its counters combined). */
export interface QueryInterval {
  /** Snapshot that opened and closed the interval. */
  from: string;
  to: string;
  calls: number;
  totalMs: number;
  meanMs: number;
}

export type QueryTrend = 'faster' | 'slower' | 'steady' | 'new';

export interface QuerySpeedSummary {
  queryid: string;
  label: string;
  /** Mean of the latest night, in ms. */
  latestMeanMs: number;
  latestCalls: number;
  /** Pooled mean of the nights in the week before, or null when there are none. */
  baselineMeanMs: number | null;
  /** (latest - baseline) / baseline, or null without a baseline. */
  changeFraction: number | null;
  trend: QueryTrend;
  /** Interval means, oldest first, for the sparkline. */
  series: number[];
  /** Time the latest night used in total, to rank by impact. */
  latestTotalMs: number;
}

export interface QuerySpeedView {
  /** Time of the newest snapshot, or null when there is none. */
  latestSnapshotAt: string | null;
  rows: QuerySpeedSummary[];
  /** Queries seen earlier that had no usable comparison for the latest night. */
  missingCount: number;
}

/** Fewer calls than this in the latest night is too thin to call faster or slower. */
export const MIN_CALLS_FOR_TREND = 20;
/** A change smaller than this either way reads as steady. */
export const STEADY_BAND = 0.1;
/** The baseline is the nights that ended within this many days before the latest night began. */
export const BASELINE_DAYS = 7;
/** An interval longer than this is not "a night" (a query was missing from the top 30 in between). */
export const MAX_INTERVAL_HOURS = 36;
/** A newest snapshot older than this is stale. */
export const STALE_AFTER_HOURS = 36;
export const MAX_ROWS = 12;

const HOUR_MS = 3_600_000;
const identity = (r: QuerySpeedRow) => `${r.queryid}:${r.userid}:${r.toplevel}`;

/**
 * Intervals for ONE counter identity's snapshots. A pair is skipped when the entry was recreated
 * (different `stats_since`) or the counters went backwards, because the difference would be
 * meaningless.
 */
function counterIntervals(rows: QuerySpeedRow[]): QueryInterval[] {
  const sorted = [...rows].sort((a, b) => a.captured_at.localeCompare(b.captured_at));
  const out: QueryInterval[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    const calls = next.calls - prev.calls;
    const totalMs = next.total_exec_time_ms - prev.total_exec_time_ms;
    if (prev.stats_since !== next.stats_since || calls < 0 || totalMs < 0) continue;
    if (calls === 0) continue;
    out.push({
      from: prev.captured_at,
      to: next.captured_at,
      calls,
      totalMs,
      meanMs: totalMs / calls,
    });
  }
  return out;
}

/** Per-counter intervals of one query, summed where they share the same two snapshots. */
export function buildIntervals(rows: QuerySpeedRow[]): QueryInterval[] {
  const byIdentity = new Map<string, QuerySpeedRow[]>();
  for (const row of rows) {
    const list = byIdentity.get(identity(row));
    if (list) list.push(row);
    else byIdentity.set(identity(row), [row]);
  }
  const merged = new Map<string, QueryInterval>();
  for (const list of byIdentity.values()) {
    for (const iv of counterIntervals(list)) {
      const key = `${iv.from}|${iv.to}`;
      const have = merged.get(key);
      if (have) {
        have.calls += iv.calls;
        have.totalMs += iv.totalMs;
        have.meanMs = have.totalMs / have.calls;
      } else merged.set(key, { ...iv });
    }
  }
  return [...merged.values()].sort((a, b) => a.to.localeCompare(b.to));
}

function pooledMean(intervals: QueryInterval[]): number | null {
  const calls = intervals.reduce((sum, i) => sum + i.calls, 0);
  if (calls === 0) return null;
  return intervals.reduce((sum, i) => sum + i.totalMs, 0) / calls;
}

const spanHours = (iv: QueryInterval) => (Date.parse(iv.to) - Date.parse(iv.from)) / HOUR_MS;

function trendFor(latestCalls: number, change: number | null): QueryTrend {
  if (change === null || latestCalls < MIN_CALLS_FOR_TREND) return 'new';
  if (change <= -STEADY_BAND) return 'faster';
  if (change >= STEADY_BAND) return 'slower';
  return 'steady';
}

/**
 * The card's data. "Last night" is the interval that ends at the NEWEST snapshot overall and spans
 * at most 36 hours; a query without one is counted as missing, never shown with an older result.
 * The baseline is the nights that ended in the 7 days before that night began.
 */
export function buildQuerySpeedView(rows: QuerySpeedRow[]): QuerySpeedView {
  const latestSnapshotAt = rows.reduce<string | null>(
    (max, r) => (max === null || r.captured_at > max ? r.captured_at : max),
    null
  );
  const byQuery = new Map<string, QuerySpeedRow[]>();
  for (const row of rows) {
    const list = byQuery.get(row.queryid);
    if (list) list.push(row);
    else byQuery.set(row.queryid, [row]);
  }

  const summaries: QuerySpeedSummary[] = [];
  let missingCount = 0;
  for (const [queryid, list] of byQuery) {
    const nights = buildIntervals(list).filter(i => spanHours(i) <= MAX_INTERVAL_HOURS);
    const latest = nights.find(i => i.to === latestSnapshotAt);
    if (!latest) {
      missingCount += 1;
      continue;
    }
    const weekStart = Date.parse(latest.from) - BASELINE_DAYS * 24 * HOUR_MS;
    const earlier = nights.filter(i => i.to <= latest.from && Date.parse(i.to) > weekStart);
    const baseline = pooledMean(earlier);
    const change = baseline && baseline > 0 ? (latest.meanMs - baseline) / baseline : null;
    const newest = [...list].sort((a, b) => b.captured_at.localeCompare(a.captured_at))[0];
    summaries.push({
      queryid,
      label: newest.label,
      latestMeanMs: latest.meanMs,
      latestCalls: latest.calls,
      baselineMeanMs: baseline,
      changeFraction: change,
      trend: trendFor(latest.calls, change),
      series: nights.map(i => i.meanMs),
      latestTotalMs: latest.totalMs,
    });
  }
  summaries.sort((a, b) => b.latestTotalMs - a.latestTotalMs);
  return { latestSnapshotAt, rows: summaries.slice(0, MAX_ROWS), missingCount };
}

/** Whole hours since the newest snapshot, or null when there is none. */
export function snapshotAgeHours(view: QuerySpeedView, now: Date): number | null {
  return view.latestSnapshotAt === null
    ? null
    : (now.getTime() - Date.parse(view.latestSnapshotAt)) / HOUR_MS;
}

/** Distinct nights in the data; the card needs two to show anything. */
export function snapshotCount(rows: QuerySpeedRow[]): number {
  return new Set(rows.map(r => r.captured_at)).size;
}

export function formatMs(ms: number): string {
  return ms >= 100 ? `${Math.round(ms)} ms` : `${ms.toFixed(1)} ms`;
}

export function formatChange(change: number): string {
  const pct = Math.round(Math.abs(change) * 100);
  return `${change < 0 ? '\u2193' : '\u2191'} ${pct}%`;
}
