import type { TVEntry } from './types';

/**
 * The next `limit` dogs on the board. The class's rows arrive already in the shared run order
 * (`groupEntriesByClass`, MYK9-2630), the same comparator as Show Desk, Ringside and the printed
 * sheets; this only drops the dog in the ring and the scored ones. Which dogs the board receives
 * at all is `tv_board_entries` (brought into line in MYK9-2631).
 */
/** How many upcoming dogs the TV class card lists (MYK9-1511); the mobile list keeps its own shorter window. */
export const TV_NEXT_UP_LIMIT = 8;

export function tvNextUp(entries: readonly TVEntry[], limit: number): TVEntry[] {
  if (limit <= 0) return [];
  return entries.filter(entry => !entry.isInRing && !entry.isScored).slice(0, limit);
}
