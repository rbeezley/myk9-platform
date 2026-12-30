import { useMemo } from 'react';
import {
  usePageExportAction,
  useShowDeskToolsRegistration,
} from '@/features/actions/pageEditTarget';
import type { ShowToolItem } from '@/features/actions/showToolActions';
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
  /** A show is open and no status change is in flight (the export's own gate). */
  exportEnabled: boolean;
  onExport: () => void;
  /** The show is closed: a run-out offer asks for nothing (MYK9-3819). */
  showClosed?: boolean;
}

/**
 * What Entry Forms hands the header Actions menu (MYK9-1594): the four entry lists (each badged
 * in the menu when it has something waiting; the Actions button itself carries no count; the
 * Check-in desk is one of the lists) and Export CSV. Add entry is the show menu's own row (MYK9-3666). These were the toolbar's Show: select, More popover and Add Entry; the
 * header menu is the one menu, and the show page's own `useShowDeskToolsRegistration` replaces
 * this registration when the viewer leaves for it.
 */
export function useEntryManagementHeaderActions({
  showId,
  canManage,
  counts,
  exportEnabled,
  onExport,
  showClosed = false,
}: UseEntryManagementHeaderActionsOptions): number | undefined {
  const { pulls, moveUps, registrationNeeded } = counts;
  const waiting = useWaitlistWaiting(showId, canManage, showClosed);
  const waitlist = waiting?.count;
  const tools = useMemo<ShowToolItem[]>(() => {
    if (!showId) return [];
    return buildEntryListTools(showId, { pulls, moveUps, registrationNeeded, waitlist });
  }, [showId, pulls, moveUps, registrationNeeded, waitlist]);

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
