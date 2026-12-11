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
  captured_at: string;
  query_text: string;
  calls: number;
  total_exec_time_ms: number;
  stats_reset: string | null;
}

/** The queries between two consecutive snapshots of one query. */
export interface QueryInterval {
  /** Snapshot that closed the interval. */
  to: string;
  calls: number;
  totalMs: number;
  meanMs: number;
}

export type QueryTrend = 'faster' | 'slower' | 'steady' | 'new';

export interface QuerySpeedSummary {
  queryid: string;
  label: string;
  /** Mean of the latest interval, in ms. */
  latestMeanMs: number;
  latestCalls: number;
  /** Pooled mean of the intervals before the latest, or null when there are none. */
  baselineMeanMs: number | null;
  /** (latest - baseline) / baseline, or null without a baseline. */
  changeFraction: number | null;
  trend: QueryTrend;
  /** Interval means, oldest first, for the sparkline. */
  series: number[];
  /** Time the latest interval used in total, to rank by impact. */
  latestTotalMs: number;
}

/** Fewer calls than this in the latest interval is too thin to call faster or slower. */
export const MIN_CALLS_FOR_TREND = 20;
/** A change smaller than this either way reads as steady. */
export const STEADY_BAND = 0.1;
/** How many earlier intervals make up the baseline ("the week before"). */
export const BASELINE_INTERVALS = 7;
export const MAX_ROWS = 12;

/**
 * Intervals for one query's snapshots (any order). A pair is skipped when the counters went
 * backwards or the stats were reset between the two, because the difference would be meaningless.
 */
export function buildIntervals(rows: QuerySpeedRow[]): QueryInterval[] {
  const sorted = [...rows].sort((a, b) => a.captured_at.localeCompare(b.captured_at));
  const intervals: QueryInterval[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    const calls = next.calls - prev.calls;
    const totalMs = next.total_exec_time_ms - prev.total_exec_time_ms;
    if (prev.stats_reset !== next.stats_reset || calls <= 0 || totalMs < 0) continue;
    intervals.push({ to: next.captured_at, calls, totalMs, meanMs: totalMs / calls });
  }
  return intervals;
}

function pooledMean(intervals: QueryInterval[]): number | null {
  const calls = intervals.reduce((sum, i) => sum + i.calls, 0);
  if (calls === 0) return null;
  return intervals.reduce((sum, i) => sum + i.totalMs, 0) / calls;
}

/** A readable name for a normalised query. Falls back to its first words. */
export function labelForQuery(text: string): string {
  if (text.includes('wal->>')) return 'Realtime change feed';
  const fn = /"public"\."([a-z0-9_]+)"\(/i.exec(text);
  if (text.includes('pgrst_call') && fn) return `Function ${fn[1]}`;
  const table = /\bFROM\s+"public"\."([a-z0-9_]+)"/i.exec(text);
  if (table) {
    // The same table is read several ways; the select list tells them apart.
    const shape = /\bSELECT\s+"public"\."[a-z0-9_]+"\.("id"|\*)\s+FROM/i.exec(text);
    const suffix = shape ? (shape[1] === '*' ? ' (full rows)' : ' (ids only)') : '';
    return `Sync read: ${table[1]}${suffix}`;
  }
  const trimmed = text.replace(/\s+/g, ' ').trim();
  return trimmed.length > 60 ? `${trimmed.slice(0, 57)}...` : trimmed;
}

function trendFor(latestCalls: number, change: number | null): QueryTrend {
  if (change === null || latestCalls < MIN_CALLS_FOR_TREND) return 'new';
  if (change <= -STEADY_BAND) return 'faster';
  if (change >= STEADY_BAND) return 'slower';
  return 'steady';
}

/** One summary per query that has at least one interval, heaviest latest interval first. */
export function summarizeQuerySpeed(rows: QuerySpeedRow[]): QuerySpeedSummary[] {
  const byQuery = new Map<string, QuerySpeedRow[]>();
  for (const row of rows) {
    const list = byQuery.get(row.queryid);
    if (list) list.push(row);
    else byQuery.set(row.queryid, [row]);
  }

  const summaries: QuerySpeedSummary[] = [];
  for (const [queryid, list] of byQuery) {
    const intervals = buildIntervals(list);
    const latest = intervals.at(-1);
    if (!latest) continue;
    const earlier = intervals.slice(-1 - BASELINE_INTERVALS, -1);
    const baseline = pooledMean(earlier);
    const change = baseline && baseline > 0 ? (latest.meanMs - baseline) / baseline : null;
    const newest = [...list].sort((a, b) => b.captured_at.localeCompare(a.captured_at))[0];
    summaries.push({
      queryid,
      label: labelForQuery(newest.query_text),
      latestMeanMs: latest.meanMs,
      latestCalls: latest.calls,
      baselineMeanMs: baseline,
      changeFraction: change,
      trend: trendFor(latest.calls, change),
      series: intervals.map(i => i.meanMs),
      latestTotalMs: latest.totalMs,
    });
  }
  return summaries.sort((a, b) => b.latestTotalMs - a.latestTotalMs).slice(0, MAX_ROWS);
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
  return `${change < 0 ? '↓' : '↑'} ${pct}%`;
}
