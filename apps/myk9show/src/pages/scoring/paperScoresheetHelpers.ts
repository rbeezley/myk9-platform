import { sortByExhibitorOrder } from './paper-scoring-types';
import type { ScoringEntry } from './types';

export function getClassDetailsHref({
  showId,
  trialId,
  classId,
}: {
  showId?: string | undefined;
  trialId?: string | undefined;
  classId?: string | undefined;
}): string | null {
  if (!classId) return null;
  if (showId && trialId) return `/shows/${showId}/trials/${trialId}/classes/${classId}`;
  return `/classes/${classId}`;
}

/** The next dog to score after `from`, in exhibitor order. */
export function nextUnscoredAfter(entries: ScoringEntry[], from: string): string | null {
  return (
    sortByExhibitorOrder(entries).find(e => !e.isScored && e.entryId !== from)?.entryId ?? null
  );
}
