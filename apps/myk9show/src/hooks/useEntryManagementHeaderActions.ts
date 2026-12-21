import { useMemo } from 'react';
import { getClosedShowEntryBlock } from '@/features/show-map/closedShowEntryBlock';
import { useQuery } from '@tanstack/react-query';
import { getClassesWithCapacity } from '@/services/database/day-of-operations';
import {
  usePageExportAction,
  useShowDeskToolsRegistration,
} from '@/features/actions/pageEditTarget';
import type { ShowToolItem } from '@/features/actions/showToolActions';
import { buildShowDeskLateEntryPath } from '@/pages/RegistrationWizardPage.routes';
import {
  buildEntryListTools,
  type EntryListCounts,
} from '@/components/entries/management/entryManagementViews';
import { useWaitlistWaiting } from '@/features/waiting-for-you/useWaitlistWaiting';

interface UseEntryManagementHeaderActionsOptions {
  showId: string | undefined;
  /** The viewer manages this show (resolved), the gate the header applies to every tool row. */
  canManage: boolean;
  /** The Waitlist count is read here (it is its own read); the page passes the rest. */
  counts: Omit<EntryListCounts, 'waitlist'>;
  /** Set when the viewer manages the show but is not its trial secretary. */
  secretaryOnlyReason: string | undefined;
  /** The show is closed (MYK9-2622): a late entry would re-expect a dog, so it says to reopen first. */
  isShowClosed?: boolean | undefined;
  /**
   * Changes whenever the page's entries do (a pull, a reject, a new entry), so the capacity
   * answer behind Add late entry is re-read instead of kept for the life of the page.
   */
  entriesVersion: string;
  /** A show is open and no status change is in flight (the export's own gate). */
  exportEnabled: boolean;
  onExport: () => void;
}

/** The retired Late entry card's key, plus the entries version that invalidates it. */
const classCapacityKey = (showId: string, entriesVersion: string) =>
  ['show-workbench', showId, 'class-capacity', entriesVersion] as const;

async function hasOpenClass(showId: string): Promise<boolean> {
  const { data, error } = await getClassesWithCapacity(showId);
  if (error) throw error;
  return (data ?? []).some(cls => cls.available_spots > 0);
}

/**
 * Why "Add late entry" is unavailable, or undefined when it is open. One decision for the Actions
 * menu row and the Entry Forms status card (MYK9-3246), so the card never offers what the menu refuses.
 */
export function useLateEntryReason({
  showId,
  secretaryOnlyReason,
  isShowClosed,
  entriesVersion,
}: {
  showId: string | undefined;
  secretaryOnlyReason?: string | undefined;
  isShowClosed?: boolean | undefined;
  entriesVersion: string;
}): string | undefined {
  // No capacity read at all when the viewer could not act on the answer. While it loads the row
  // stays enabled: a disabled flash is worse than a wizard that says the class is full.
  const capacity = useQuery({
    queryKey: classCapacityKey(showId ?? '', entriesVersion),
    queryFn: () => hasOpenClass(showId ?? ''),
    enabled: Boolean(showId) && secretaryOnlyReason === undefined,
  });
  // The role reason outranks the capacity one.
  return (
    secretaryOnlyReason ??
    getClosedShowEntryBlock(isShowClosed, 'add') ??
    (capacity.isError
      ? 'Class availability is unavailable'
      : capacity.data === false
        ? 'No classes with space'
        : undefined)
  );
}

/**
 * What Entry Forms hands the header Actions menu (MYK9-1594): the four entry lists (each badged
 * in the menu when it has something waiting; the Actions button itself carries no count), Add late entry
 * (the Check-in desk is one of the lists), and Export CSV. These were the toolbar's Show: select, More popover and Add Entry; the
 * header menu is the one menu, and the show page's own `useShowDeskToolsRegistration` replaces
 * this registration when the viewer leaves for it.
 */
export function useEntryManagementHeaderActions({
  showId,
  canManage,
  counts,
  secretaryOnlyReason,
  isShowClosed,
  entriesVersion,
  exportEnabled,
  onExport,
}: UseEntryManagementHeaderActionsOptions): number | undefined {
  const { pulls, moveUps, registrationNeeded } = counts;
  const waiting = useWaitlistWaiting(showId, canManage);
  const waitlist = waiting?.count;
  const lateEntryReason = useLateEntryReason({
    showId,
    secretaryOnlyReason,
    isShowClosed,
    entriesVersion,
  });
  const tools = useMemo<ShowToolItem[]>(() => {
    if (!showId) return [];
    return [
      ...buildEntryListTools(showId, { pulls, moveUps, registrationNeeded, waitlist }),
      {
        // Late entry is a mode of the secretary flow, not a second way to add an entry
        // (MYK9-954 -> MYK9-1242), so it keeps the flow's own access reason.
        id: 'late-entry',
        group: 'show-day',
        title: 'Add late entry',
        href: buildShowDeskLateEntryPath(showId),
        ...(lateEntryReason !== undefined && { disabledReason: lateEntryReason }),
      },
    ];
  }, [showId, pulls, moveUps, registrationNeeded, waitlist, lateEntryReason]);

  useShowDeskToolsRegistration(
    tools,
    // MYK9-3254: no count on the Show tools button here. The Needs Attention tab is the one
    // count; each list keeps its own row badge inside the menu.
    { count: 0, tone: 'routine', incomplete: false },
    canManage,
    showId
  );
  usePageExportAction({ id: 'entries', enabled: exportEnabled, run: onExport });
  // MYK9-3186: everyone on the waitlists, for the count link on the page. Handed back from this
  // one read so the page mounts no second subscriber to the same replica tables.
  return waiting?.onWaitlist;
}
