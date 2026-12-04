import { compareRunOrder } from '../../../../../supabase/functions/_shared/runOrder';
import type { TVEntry } from './types';

/**
 * The next `limit` dogs on the board, in the shared run order (MYK9-2630): the same comparator as
 * Show Desk, Ringside and the printed sheets, so a missing run order falls back to the armband and
 * a shared run order breaks the same way on every screen. Which dogs the board receives at all is
 * `tv_board_entries` (brought into line in MYK9-2631).
 */
export function tvNextUp(entries: readonly TVEntry[], limit: number): TVEntry[] {
  if (limit <= 0) return [];
  return entries
    .filter(entry => !entry.isInRing && !entry.isScored)
    .sort(compareRunOrder)
    .slice(0, limit);
}
