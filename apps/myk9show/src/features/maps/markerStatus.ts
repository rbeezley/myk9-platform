import type { Show } from '@/types/show-types';
import { getEntryStatus } from '@/utils/entryStatusUtils';

export type ShowMarkerStatus = 'open' | 'closing-soon' | 'closed';

/** Show statuses whose entry availability is decided by the entry window. */
const ENTERABLE_STATUSES: ReadonlySet<string> = new Set(['published', 'accepting_entries']);

/**
 * Marker color status for the Find Shows map.
 *
 * Entry availability delegates to getEntryStatus — the same timezone-aware,
 * close-date-inclusive rule the browse cards display — so a pin and its card
 * never disagree. Lifecycle statuses outside the enterable pair (draft,
 * cancelled, completed, ...) always render closed.
 */
export function deriveShowMarkerStatus(show: Show): ShowMarkerStatus {
  if (!ENTERABLE_STATUSES.has(show.status)) return 'closed';

  const entry = getEntryStatus(show);
  // not_yet_open, window_unknown, closed and setup_incomplete all land here:
  // the map has no "opens later" pin, and a window nobody set must not get one.
  if (!entry.canEnter) return 'closed';

  return entry.status === 'closing_soon' ? 'closing-soon' : 'open';
}
