import type { ViewMode } from './browseShowsViewModes';

/**
 * Cards for everyone except the secretary/admin Managing tab, whose working
 * list is the table. Guests and multi-role users used to land on the table,
 * which needed a horizontal scrollbar to read (MYK9-427). On a phone Managing opens on cards too:
 * the table scrolled sideways and cut off Location and every column after it (MYK9-3587).
 */
export function getDefaultViewMode(selectedTab: string, isPhone: boolean): ViewMode {
  return selectedTab === 'managing' && !isPhone ? 'table' : 'cards';
}

export const SHOWS_UNAVAILABLE = "We couldn't load the shows.";
/** A signed-out guest's list is online-only (MYK9-780), so offline says so. */
export const SHOWS_OFFLINE = "You're offline. Connect to the internet to see shows.";
