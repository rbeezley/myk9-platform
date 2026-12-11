/**
 * Query-speed math for the /admin/health "Query speed" card (MYK9-2932).
 *
 * The database keeps cumulative counters since its last stats reset, so a lifetime mean barely
 * moves after a fix. The nightly capture therefore stores, with every counter, the part of it that
 * happened since the previous snapshot (worked out in SQL, where the counter identity and resets
 * are known). This module only adds up those finished numbers: a night's mean is the sum of
 * delta time over the sum of delta calls, across all counters of one query.
 */

/** One stored row of `query_speed_snapshots`. */
export interface QuerySpeedRow {
  queryid: string;
  captured_at: string;
  label: string;
  /** Calls since the previous snapshot, or null when the database could not tell. */
  delta_calls: number | null;
  /** Database time (ms) since the previous snapshot, or null when unknown. */
  delta_total_ms: number | null;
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
  /** Night means, oldest first, for the sparkline. */
  series: number[];
  /** Time the latest night used in total, to rank by impact. */
  latestTotalMs: number;
}

export interface QuerySpeedView {
  /** Time of the newest snapshot, or null when there is none. */
  latestSnapshotAt: string | null;
  rows: QuerySpeedSummary[];
  /** Queries with no complete night at the newest snapshot. */
  missingCount: number;
}

/** Fewer calls than this in the latest night is too thin to call faster or slower. */
export const MIN_CALLS_FOR_TREND = 20;
/** A change smaller than this either way reads as steady. */
export const STEADY_BAND = 0.1;
/** The baseline is the nights in this many days before the latest snapshot. */
export const BASELINE_DAYS = 7;
/** A newest snapshot older than this is stale. */
export const STALE_AFTER_HOURS = 36;
export const MAX_ROWS = 12;

const HOUR_MS = 3_600_000;

interface Night {
  at: string;
  calls: number;
  totalMs: number;
}

/** A query's nights. A night counts only when every counter of the query had a known delta. */
function nightsOf(rows: QuerySpeedRow[]): Night[] {
  const byAt = new Map<string, { calls: number; totalMs: number; complete: boolean }>();
  for (const row of rows) {
    const night = byAt.get(row.captured_at) ?? { calls: 0, totalMs: 0, complete: true };
    if (row.delta_calls === null || row.delta_total_ms === null) night.complete = false;
    else {
      night.calls += row.delta_calls;
      night.totalMs += row.delta_total_ms;
    }
    byAt.set(row.captured_at, night);
  }
  return [...byAt.entries()]
    .filter(([, n]) => n.complete && n.calls > 0)
    .map(([at, n]) => ({ at, calls: n.calls, totalMs: n.totalMs }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

function trendFor(latestCalls: number, change: number | null): QueryTrend {
  if (change === null || latestCalls < MIN_CALLS_FOR_TREND) return 'new';
  if (change <= -STEADY_BAND) return 'faster';
  if (change >= STEADY_BAND) return 'slower';
  return 'steady';
}

/**
 * The card's data. "Last night" is the night that ends at the NEWEST snapshot overall; a query
 * without a complete one is counted as missing, never shown with an older result. The baseline is
 * the complete nights in the 7 days before it.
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
    const nights = nightsOf(list);
    const latest = nights.find(n => n.at === latestSnapshotAt);
    if (!latest || latestSnapshotAt === null) {
      missingCount += 1;
      continue;
    }
    const weekStart = Date.parse(latestSnapshotAt) - BASELINE_DAYS * 24 * HOUR_MS - HOUR_MS;
    const earlier = nights.filter(n => n.at < latest.at && Date.parse(n.at) >= weekStart);
    const earlierCalls = earlier.reduce((sum, n) => sum + n.calls, 0);
    const baseline =
      earlierCalls > 0 ? earlier.reduce((sum, n) => sum + n.totalMs, 0) / earlierCalls : null;
    const latestMean = latest.totalMs / latest.calls;
    const change = baseline && baseline > 0 ? (latestMean - baseline) / baseline : null;
    const newest = [...list].sort((a, b) => b.captured_at.localeCompare(a.captured_at))[0];
    summaries.push({
      queryid,
      label: newest.label,
      latestMeanMs: latestMean,
      latestCalls: latest.calls,
      baselineMeanMs: baseline,
      changeFraction: change,
      trend: trendFor(latest.calls, change),
      series: nights.map(n => n.totalMs / n.calls),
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
