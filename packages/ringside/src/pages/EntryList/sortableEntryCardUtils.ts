/**
 * SortableEntryCard Utility Functions
 *
 * Pure helpers for result normalization, status display, and placement
 * formatting. Extracted from `SortableEntryCard.tsx` (DEBT-008 in
 * apps/myk9q) to reduce that component's complexity, then moved into
 * @myk9/ringside in PR E2a — pure helpers + hooks extraction.
 *
 * Host app re-exports this module via
 * apps/myk9q/src/pages/EntryList/sortableEntryCardUtils.ts as a shim so
 * existing callers (SortableEntryCard.tsx)
 * keep working unchanged.
 */

import { ordinal } from './ordinal';

// ========================================
// HELPER FUNCTIONS
// ========================================

/**
 * Normalize result text to standard display format
 */
export function normalizeResultText(result: string | null | undefined): string {
  const normalized = (result || '').toLowerCase();
  if (normalized === 'q' || normalized === 'qualified') return 'Q';
  if (normalized === 'nq' || normalized === 'non-qualifying') return 'NQ';
  if (normalized === 'abs' || normalized === 'absent' || normalized === 'e') return 'ABS';
  if (normalized === 'ex' || normalized === 'excused') return 'EX';
  if (normalized === 'dq' || normalized === 'disqualified') return 'DQ';
  if (normalized === 'wd' || normalized === 'withdrawn') return 'WD';
  return result || 'N/A';
}

/**
 * Get placement text (1st, 2nd, etc.)
 */
export function getPlacementText(placement: number): string {
  return ordinal(placement);
}
