/**
 * The entry limit as a visitor reads it, one statement for every landing style. The limit
 * counts entries (one dog in one class), the same unit the premium PDF's "Total entry limit"
 * line uses.
 *
 * Without a show-wide limit the page points at the daily limits instead of saying there is
 * none (MYK9-3161; wording chosen by the owner). Those are the per-judge-day limit
 * (`shows.default_judge_day_capacity`, never null), which binds a class once a judge is
 * confirmed on it.
 */
export function formatEntryLimit(entryLimit: number | null): string {
  if (entryLimit == null) return 'Limits apply per day';
  return `${entryLimit} ${entryLimit === 1 ? 'entry' : 'entries'}`;
}
