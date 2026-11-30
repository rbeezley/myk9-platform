/**
 * The entry limit as a visitor reads it, one statement for every landing style. The limit
 * counts entries (one dog in one class), the same unit the premium PDF's "Total entry limit"
 * line uses. No limit is stated plainly, never a bare "Open" that reads like a status.
 */
export function formatEntryLimit(entryLimit: number | null): string {
  if (entryLimit == null) return 'No entry limit';
  return `${entryLimit} ${entryLimit === 1 ? 'entry' : 'entries'}`;
}
