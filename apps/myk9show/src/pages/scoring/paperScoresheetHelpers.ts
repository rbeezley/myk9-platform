import { getShowDeskClassHref } from '@/features/show-map/cockpit/cockpitRoutes';
import { sortByExhibitorOrder } from './paper-scoring-types';
import type { ScoringEntry } from './types';

/**
 * Where "back to the class" goes from the paper scoresheet: the class on Show Desk, on its day
 * (MYK9-2669). Only staff reach this page, and a class has one home for staff. Until the show is
 * known there is nothing to link to, so the caller falls back to history.
 */
export function getClassShowDeskHref({
  showId,
  classId,
  trialDate,
}: {
  showId?: string | undefined;
  classId?: string | undefined;
  trialDate?: string | undefined;
}): string | null {
  if (!classId || !showId) return null;
  return getShowDeskClassHref({ showId, classId, day: trialDate });
}

/** The next dog to score after `from`, in exhibitor order. */
export function nextUnscoredAfter(entries: ScoringEntry[], from: string): string | null {
  return (
    sortByExhibitorOrder(entries).find(e => !e.isScored && e.entryId !== from)?.entryId ?? null
  );
}
