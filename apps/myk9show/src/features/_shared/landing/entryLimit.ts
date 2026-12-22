/**
 * The entry limit as a visitor reads it, one statement for every landing style. The limit
 * counts entries (one dog in one class), the same unit the premium PDF's "Total entry limit"
 * line uses.
 *
 * Without a show-wide limit, entries are still capped: every show has a daily limit per judge
 * (`shows.default_judge_day_capacity`, never null), so "No entry limit" would be false
 * (MYK9-3161; wording chosen by the owner).
 */
export function formatEntryLimit(entryLimit: number | null): string {
  if (entryLimit == null) return 'Limits apply per day';
  return `${entryLimit} ${entryLimit === 1 ? 'entry' : 'entries'}`;
}
