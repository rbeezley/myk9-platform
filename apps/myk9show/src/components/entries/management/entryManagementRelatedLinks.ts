import {
  getShowDeskClassHref,
  getShowHomeTrialHref,
} from '@/features/show-map/cockpit/cockpitRoutes';
import type { RelatedContextLinkItem } from '@/components/common/RelatedContextLinks';

export interface EntryManagementRelatedLinksInput {
  isStaff: boolean;
  showId: string | null | undefined;
  trialFilter: string | null;
  classFilter: string | null;
  /** IDs of classes already loaded for the active trial filter — the class
   * link only renders when `classFilter` is one of these, so the link never
   * points at a class the page hasn't actually loaded/verified for this trial. */
  loadedTrialClassIds: readonly string[];
  /** The class's trial date (YYYY-MM-DD); Show Desk needs it to focus the class on its day. */
  classDay?: string | null | undefined;
}

/**
 * Related-context links shown near Entry Management's existing
 * When a trial filter is active, link to that trial on the Overview (MYK9-1320);
 * when a class filter is also active, link to that class on Show Desk. Built entirely from loaded filter state — no new queries.
 */
export function buildEntryManagementRelatedLinks({
  isStaff,
  showId,
  trialFilter,
  classFilter,
  loadedTrialClassIds,
  classDay,
}: EntryManagementRelatedLinksInput): RelatedContextLinkItem[] {
  if (!isStaff || !showId || !trialFilter) {
    return [];
  }

  const items: RelatedContextLinkItem[] = [
    {
      key: 'trial-details',
      label: 'Trial on Show Desk',
      href: getShowHomeTrialHref(showId, { id: trialFilter }),
    },
  ];

  if (classFilter && loadedTrialClassIds.includes(classFilter)) {
    items.push({
      key: 'class-details',
      label: 'Class Details',
      href: getShowDeskClassHref({ showId, classId: classFilter, day: classDay }),
    });
  }

  return items;
}
