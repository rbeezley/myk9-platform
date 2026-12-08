import type { JudgeDashboardStats } from '../judgeStatsUtils';

/**
 * The one line under the judge home's greeting, in place of the four stat tiles (MYK9-2878):
 * "2 classes today · 1 completed · 1 of 2 entries scored". Entry totals are left out, never
 * guessed, while the entry replica is cold; a partial read says how many classes were counted.
 */
export function judgeSummaryLine(todayCount: number, stats: JudgeDashboardStats): string {
  if (todayCount === 0) return 'No classes today';
  const parts = [
    `${todayCount} ${todayCount === 1 ? 'class' : 'classes'} today`,
    `${stats.completedCount} completed`,
  ];
  if (stats.totalEntries !== null && stats.judgedEntries !== null) {
    const scored = `${stats.judgedEntries} of ${stats.totalEntries} entries scored`;
    parts.push(
      stats.entryCountsStatus === 'partial'
        ? `${scored} (${stats.entryCountsAvailableAssignments} of ${stats.entryCountsAssignmentCount} classes loaded)`
        : scored
    );
  } else {
    parts.push('entry totals unavailable');
  }
  return parts.join(' · ');
}
