import { getShowDeskClassHref } from '@/features/show-map/cockpit/cockpitRoutes';
import { getClassDetailHref } from '@/utils/classDetailHref';
import { sortByExhibitorOrder } from './paper-scoring-types';
import type { ScoringEntry } from './types';

/**
 * Where "back to the class" goes from the paper scoresheet (MYK9-2669). A viewer who can manage
 * the show gets the class on Show Desk, on its trial day. A judge who cannot open the desk, or a
 * scorer whose show is not resolved yet, keeps the class page, which `ClassDetailsRedirect`
 * resolves on its own.
 */
export function getClassBackHref({
  showId,
  classId,
  trialId,
  trialDate,
  canManageShow,
}: {
  showId?: string | undefined;
  trialId?: string | undefined;
  classId?: string | undefined;
  trialDate?: string | undefined;
  canManageShow: boolean;
}): string | null {
  if (!classId) return null;
  if (canManageShow && showId) return getShowDeskClassHref({ showId, classId, day: trialDate });
  if (showId && trialId) return getClassDetailHref(showId, trialId, classId);
  return `/classes/${classId}`;
}

/** The next dog to score after `from`, in exhibitor order. */
export function nextUnscoredAfter(entries: ScoringEntry[], from: string): string | null {
  return (
    sortByExhibitorOrder(entries).find(e => !e.isScored && e.entryId !== from)?.entryId ?? null
  );
}
