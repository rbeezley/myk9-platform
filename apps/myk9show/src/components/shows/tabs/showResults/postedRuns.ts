/**
 * Which of the viewer's runs have a result the show has released, shared by "Your results" and the
 * show card so the two never count differently (MYK9-3463).
 */
import type { EnrichedShowEntry } from '@/hooks/useShowEntriesForUser';

/**
 * A posted result of a run that happened. Only what the record says: inferring which unposted
 * entries ran (date, queue state) has no safe answer, so they are not listed.
 */
export function isPosted(entry: EnrichedShowEntry): boolean {
  return !!entry.result?.isReleased && !entry.didNotCompete && entry.checkInStatus !== 'pulled';
}

export function placementOf(entry: EnrichedShowEntry): number | null {
  const placement = entry.result?.qualified ? entry.result.placement : undefined;
  return placement && placement > 0 ? placement : null;
}
