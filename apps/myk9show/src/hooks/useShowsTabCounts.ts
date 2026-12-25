import { useMemo, useState } from 'react';
import type { PrimaryTabDef } from '@/components/common/PrimaryTabs';
import { isUpcomingShow, monthKeyOfDate } from '@/components/shows/browse/monthScrubber.helpers';
import type { SyncableShowEntry } from '@/store/entryStore';
import type { Show } from '@/types/show-types';
import type { ShowTab, UserShowContext } from '@/types/unified-shows-types';
import { getBrowseShowsTabCount } from '@/utils/browseShowsUtils';
import { filterShowsForTab } from '@/utils/unified-shows-config';

interface UseShowsTabCountsInput {
  tabs: ShowTab[];
  selectedTab: string;
  /** A secretary or club admin, whose badges count each tab unfiltered. */
  manager: boolean;
  shows: Show[];
  entries: SyncableShowEntry[];
  userContext: UserShowContext | null;
  userId: string | undefined;
  /** The list on screen, which an exhibitor's selected badge mirrors. */
  visibleCount: number;
  /** The selected tab's shows before any filter. */
  tabShowCount: number;
  /** `'all'` or the picked `YYYY-MM`. */
  month: string;
}

/**
 * The Shows page's tab badges and the result line's "of N". For a manager they name the same set:
 * every show she manages on Managing (past included), upcoming shows on Browse All (MYK9-3562).
 */
export function useShowsTabCounts({
  tabs,
  selectedTab,
  manager,
  shows,
  entries,
  userContext,
  userId,
  visibleCount,
  tabShowCount,
  month,
}: UseShowsTabCountsInput): { tabDefs: PrimaryTabDef[]; resultTotal: number } {
  const [now] = useState(() => new Date());
  const upcomingCount = useMemo(() => {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return shows.filter(show => isUpcomingShow(show, startOfToday)).length;
  }, [now, shows]);

  const tabDefs = useMemo(
    () =>
      tabs.map(tab => {
        const def: PrimaryTabDef = { id: tab.id, label: tab.label };
        if (tab.icon) def.icon = tab.icon;
        let count: number | undefined;
        if (manager) {
          count =
            tab.id === 'all'
              ? upcomingCount
              : filterShowsForTab(tab.id, shows, entries, userContext).length;
        } else {
          count =
            tab.id === selectedTab
              ? visibleCount
              : getBrowseShowsTabCount({ tab, shows, entries, userId });
        }
        if (count !== undefined) def.count = count;
        return def;
      }),
    [entries, manager, selectedTab, shows, tabs, upcomingCount, userContext, userId, visibleCount]
  );

  // A past month, or the current one, reaches shows that have ended, so "of N" counts them too.
  const reachesEndedShows = month !== 'all' && month <= monthKeyOfDate(now);
  const resultTotal =
    manager && selectedTab === 'all' && !reachesEndedShows ? upcomingCount : tabShowCount;

  return { tabDefs, resultTotal };
}
