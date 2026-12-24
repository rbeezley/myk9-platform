/**
 * The words a secretary types for a report that its name does not carry. One list, used by the
 * Show tools menu (`showToolsCatalogue`) and the Reports page search box, so the two find the
 * same report for the same word (MYK9-3057). Search-only, never shown.
 */
export const REPORT_SEARCH_ALIASES = {
  'before-trial-packet': [
    'emergency packet',
    'emergency',
    'trial box',
    'trial packet',
    'judge sheets',
    'judge packet',
  ],
  'check-in-sheet': [
    'running order',
    'run order',
    'check-in sheet',
    'armband order',
    'order of run',
  ],
  scoresheet: [
    'scoresheet',
    'scoresheets',
    'score sheet',
    'score sheets',
    'paper',
    'judge sheet',
    'judge book',
    'judges book',
  ],
  'results-sheet': ['results report', 'placements'],
  'armband-labels': ['armbands', 'armband numbers', 'labels'],
  'ribbon-counts': ['ribbon', 'ribbons', 'rosettes', 'placements count', 'pack ribbons'],
  'financial-report': [
    'money',
    'finance',
    'finances',
    'owe',
    'outstanding',
    'revenue',
    'payments',
    'totals',
    'trial financials',
    'trial entries and fees',
  ],
} as const satisfies Record<string, readonly string[]>;
