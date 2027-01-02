/**
 * Performance Statistics Engine — pure computation, no side effects.
 *
 * Normalizes platform-scored results + manual results into a common shape,
 * then computes summary statistics, breakdowns, and timelines.
 */
import type { PostedExhibitorResult } from '@/hooks/queries/releasedExhibitorResults';
import type { ManualResult } from '@/types/manual-result-types';

// ========================================
// TYPES
// ========================================

/**
 * Statuses the engine counts. Superset of ManualResultStatus: a stored
 * disqualification only exists on platform-scored entries (manual_results
 * has its own CHECK without it), and it must never be folded into NQ.
 */
export type StatsResultStatus =
  'qualified' | 'nq' | 'absent' | 'excused' | 'withdrawn' | 'disqualified';

/** Unified result shape for stats computation */
export interface NormalizedResult {
  id: string;
  source: 'platform' | 'manual';
  date: string;
  showName: string;
  /** Tells one show from another when counting shows. */
  showKey: string;
  element: string | null;
  level: string | null;
  judge: string | null;
  /** The judge's person id on results run in myK9; hand-added ones carry a name only. */
  judgeId?: string | undefined;
  status: StatsResultStatus;
  searchTimeSeconds: number | null;
  className: string | null;
}

export interface StatusBreakdown {
  qualified: number;
  nq: number;
  absent: number;
  excused: number;
  withdrawn: number;
  disqualified: number;
  total: number;
  qRate: number;
}

export interface ElementStats {
  element: string;
  breakdown: StatusBreakdown;
  avgSearchTime: number | null;
}

export interface LevelStats {
  level: string;
  breakdown: StatusBreakdown;
}

export interface JudgeStats {
  judge: string;
  /** 1 for the first judge of this name, 2 for a namesake, and so on. */
  namesake: number;
  breakdown: StatusBreakdown;
}

export interface PerformanceSummary {
  totalCompetitions: number;
  /** Shows the dog ran at. Hand-added results tell shows apart by name and year. */
  showCount: number;
  fastestTime: { seconds: number; className: string | null } | null;
  avgTime: number | null;
  firstDate: string | null;
  latestDate: string | null;
}

export interface PerformanceStats {
  overall: StatusBreakdown;
  byElement: ElementStats[];
  byLevel: LevelStats[];
  byJudge: JudgeStats[];
  summary: PerformanceSummary;
}

// ========================================
// NORMALIZATION
// ========================================

const VALID_STATUSES = [
  'qualified',
  'nq',
  'absent',
  'excused',
  'withdrawn',
  'disqualified',
] as const satisfies readonly StatsResultStatus[];

function normalizeStatus(status: string): NormalizedResult['status'] {
  if ((VALID_STATUSES as readonly string[]).includes(status)) {
    return status as NormalizedResult['status'];
  }
  return 'nq';
}

export interface ResultJudge {
  id: string;
  name: string;
}

export function normalizeExhibitorResult(
  r: PostedExhibitorResult,
  judge?: ResultJudge
): NormalizedResult {
  return {
    id: r.id,
    source: 'platform',
    date: r.showDate,
    showName: r.showName,
    showKey: r.showId,
    element: r.classElement,
    level: r.classLevel,
    judge: judge?.name ?? null,
    judgeId: judge?.id,
    status: normalizeStatus(r.resultStatus),
    searchTimeSeconds: r.searchTimeSeconds,
    className: r.className,
  };
}

export function normalizeManualResult(r: ManualResult): NormalizedResult {
  return {
    id: r.id,
    source: 'manual',
    date: r.trial_date,
    showName: r.show_name,
    showKey: r.show_name,
    element: r.element,
    level: r.level,
    judge: r.judge,
    status: normalizeStatus(r.result_status),
    searchTimeSeconds: r.search_time_seconds,
    className: null,
  };
}

// ========================================
// COMPUTATION
// ========================================

/**
 * A run the dog started. Absent and withdrawn dogs never ran, so they are not
 * part of a qualifying rate; excused and disqualified dogs did (MYK9-1011).
 */
export const STARTED_RESULTS: ReadonlySet<string> = new Set([
  'qualified',
  'nq',
  // The scoring rows' spelled-out form of `nq`.
  'non_qualifying',
  'excused',
  'disqualified',
]);

function computeBreakdown(results: NormalizedResult[]): StatusBreakdown {
  const counts: Record<StatsResultStatus, number> = {
    qualified: 0,
    nq: 0,
    absent: 0,
    excused: 0,
    withdrawn: 0,
    disqualified: 0,
  };
  for (const r of results) {
    counts[r.status]++;
  }
  const total = results.filter(r => STARTED_RESULTS.has(r.status)).length;
  return {
    ...counts,
    total,
    qRate: total > 0 ? Math.round((counts.qualified / total) * 100) : 0,
  };
}

function computeAvgTime(results: NormalizedResult[]): number | null {
  const times = results
    .filter(r => r.status === 'qualified' && r.searchTimeSeconds != null)
    .map(r => r.searchTimeSeconds!);
  if (times.length === 0) return null;
  return times.reduce((sum, t) => sum + t, 0) / times.length;
}

/**
 * One row per judge: by person id for myK9 results, so namesakes stay apart. A
 * hand-added result has only a name and joins the one myK9 judge who bears it.
 */
function computeByJudge(results: NormalizedResult[]): JudgeStats[] {
  const idsByName = new Map<string, Set<string>>();
  for (const r of results) {
    if (!r.judge || !r.judgeId) continue;
    idsByName.set(r.judge, (idsByName.get(r.judge) ?? new Set()).add(r.judgeId));
  }

  const groups = new Map<string, { name: string; results: NormalizedResult[] }>();
  for (const r of results) {
    if (!r.judge) continue;
    const ids = idsByName.get(r.judge);
    const key = r.judgeId ?? (ids?.size === 1 ? [...ids][0]! : `name:${r.judge}`);
    const group = groups.get(key) ?? { name: r.judge, results: [] };
    group.results.push(r);
    groups.set(key, group);
  }

  const seen = new Map<string, number>();
  return [...groups.values()]
    .sort((a, b) => b.results.length - a.results.length)
    .map(group => {
      const nth = (seen.get(group.name) ?? 0) + 1;
      seen.set(group.name, nth);
      return {
        judge: group.name,
        namesake: nth,
        breakdown: computeBreakdown(group.results),
      };
    });
}

/** A show's days are consecutive; a longer gap means the name was used again. */
const SAME_SHOW_GAP_DAYS = 3;

/**
 * Shows among these runs. Hand-added results carry only a show's name, so two
 * dates under one name are one show only when they sit close together.
 */
function countShows(results: NormalizedResult[]): number {
  const datesByShow = new Map<string, number[]>();
  for (const r of results) {
    const time = Date.parse(r.date);
    const dates = datesByShow.get(r.showKey) ?? [];
    // A myK9 show is one show whatever its dates; an undated run adds no second one.
    if (r.source === 'manual' && !Number.isNaN(time)) dates.push(time);
    datesByShow.set(r.showKey, dates);
  }

  let count = 0;
  for (const dates of datesByShow.values()) {
    dates.sort((a, b) => a - b);
    const gaps = dates.filter(
      (t, i) => i > 0 && t - dates[i - 1]! > SAME_SHOW_GAP_DAYS * 86_400_000
    );
    count += 1 + gaps.length;
  }
  return count;
}

/** Fewest runs before an element can be called the strongest. */
const STRONGEST_MIN_RUNS = 5;

/**
 * The element with the best qualifying rate, among those run often enough to
 * mean something. Null until two elements qualify for the comparison.
 */
export function strongestElement(byElement: ElementStats[]): string | null {
  const eligible = byElement.filter(e => e.breakdown.total >= STRONGEST_MIN_RUNS);
  if (eligible.length < 2) return null;
  const rate = (e: ElementStats) => e.breakdown.qualified / e.breakdown.total;
  return eligible.reduce((best, e) => (rate(e) > rate(best) ? e : best)).element;
}

export function computePerformanceStats(
  platformResults: PostedExhibitorResult[],
  manualResults: ManualResult[],
  /** Confirmed judge by class id, for results run in myK9. */
  judgeByClass?: ReadonlyMap<string, ResultJudge>
): PerformanceStats {
  const normalized = [
    ...platformResults.map(r => normalizeExhibitorResult(r, judgeByClass?.get(r.classId))),
    ...manualResults.map(normalizeManualResult),
  ];

  if (normalized.length === 0) {
    return {
      overall: {
        qualified: 0,
        nq: 0,
        absent: 0,
        excused: 0,
        withdrawn: 0,
        disqualified: 0,
        total: 0,
        qRate: 0,
      },
      byElement: [],
      byLevel: [],
      byJudge: [],
      summary: {
        totalCompetitions: 0,
        showCount: 0,
        fastestTime: null,
        avgTime: null,
        firstDate: null,
        latestDate: null,
      },
    };
  }

  // Overall
  const overall = computeBreakdown(normalized);

  // Groups and judges are built from started runs only, like the rate.
  const started = normalized.filter(r => STARTED_RESULTS.has(r.status));

  // By element
  const elementMap = new Map<string, NormalizedResult[]>();
  for (const r of started) {
    if (!r.element) continue;
    const arr = elementMap.get(r.element) || [];
    arr.push(r);
    elementMap.set(r.element, arr);
  }
  const byElement: ElementStats[] = Array.from(elementMap.entries())
    .map(([element, results]) => ({
      element,
      breakdown: computeBreakdown(results),
      avgSearchTime: computeAvgTime(results),
    }))
    .sort((a, b) => b.breakdown.total - a.breakdown.total);

  // By level
  const levelMap = new Map<string, NormalizedResult[]>();
  for (const r of started) {
    if (!r.level) continue;
    const arr = levelMap.get(r.level) || [];
    arr.push(r);
    levelMap.set(r.level, arr);
  }
  const byLevel: LevelStats[] = Array.from(levelMap.entries())
    .map(([level, results]) => ({
      level,
      breakdown: computeBreakdown(results),
    }))
    .sort((a, b) => b.breakdown.total - a.breakdown.total);

  const byJudge = computeByJudge(started);

  // Summary
  const qResults = normalized.filter(r => r.status === 'qualified' && r.searchTimeSeconds != null);
  let fastestTime: PerformanceSummary['fastestTime'] = null;
  if (qResults.length > 0) {
    const fastest = qResults.reduce((min, r) =>
      r.searchTimeSeconds! < min.searchTimeSeconds! ? r : min
    );
    fastestTime = { seconds: fastest.searchTimeSeconds!, className: fastest.className };
  }

  const avgTime = computeAvgTime(normalized);

  const dates = normalized
    .map(r => r.date)
    .filter(Boolean)
    .sort();

  const summary: PerformanceSummary = {
    totalCompetitions: started.length,
    showCount: countShows(started),
    fastestTime,
    avgTime,
    firstDate: dates[0] || null,
    latestDate: dates[dates.length - 1] || null,
  };

  return { overall, byElement, byLevel, byJudge, summary };
}
