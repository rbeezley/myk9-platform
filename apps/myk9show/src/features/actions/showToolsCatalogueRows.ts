import { getShowEditHref, type ShowEditFocus } from '@/components/shows/showEditRoutes';
import { REPORT_SEARCH_ALIASES } from '@/lib/reports/reportSearchAliases';
import type { ShowCatalogueGroupId } from './showToolsCatalogue';
import type { ActionIconName } from './actionRegistry';
import { getShowHomeHref } from '@/features/show-map/cockpit/cockpitRoutes';
import { SHOW_DESK_TOOL_PARAM } from './showToolActions';

/** Where the viewer stands: a link into a surface that is already mounted stays search-only. */
export interface CatalogueWhere {
  showHome: boolean;
  shellMounted: boolean;
}

export interface RowSpec {
  /** The tool id: the action id is `show-tool-<id>`, and a page's registration matches on it. */
  id: string;
  group: ShowCatalogueGroupId;
  label: string;
  description?: string;
  /** Words a secretary types that the label does not carry. Search-only, never shown. */
  aliases?: readonly string[];
  icon: ActionIconName;
  href: (showId: string, where: CatalogueWhere) => string;
  /** Left out of the menu until the viewer types (MYK9-3660). */
  typedOnly?: true;
  /** The row is for the trial secretary; a club admin sees it grey with the reason. */
  secretaryOnly?: true;
}

// The Edit show panel opens over the tab she is on (search-only) where the shell is mounted.
export const editTab =
  (tab: 'judges' | 'fees' | 'venue', focus?: ShowEditFocus) =>
  (showId: string, where: CatalogueWhere): string => {
    const href = getShowEditHref(showId, tab, focus);
    return where.shellMounted ? href.slice(href.indexOf('?')) : href;
  };
export const reportHref = (report: string) => (showId: string) =>
  `/shows/${encodeURIComponent(showId)}/reports?report=${report}`;

/** Rows added after the first catalogue (MYK9-3150), kept apart so the catalogue file stays small. */
export const SETUP_AND_REPORT_EXTRA_ROWS: readonly RowSpec[] = [
  {
    id: 'day-of-entries',
    typedOnly: true,
    group: 'tools-setup',
    label: 'Day-of entries',
    description: 'Take entries on the day of the trial, and when entries must close',
    aliases: [
      'day of entries',
      'day of show',
      'day-of-show',
      'day of',
      'walk-up',
      'walk up',
      'same day',
      'qr',
      'qr code',
    ],
    icon: 'entry-forms',
    href: editTab('venue', 'day-of-entries'),
  },
  {
    id: 'club-waivers',
    typedOnly: true,
    group: 'tools-setup',
    label: 'Club waivers',
    description: 'Waivers exhibitors accept at checkout',
    aliases: ['waiver', 'waivers', 'liability', 'release form', 'agreement', 'sign'],
    icon: 'edit',
    href: editTab('venue'),
  },
  {
    id: 'before-trial-packet',
    group: 'tools-reports',
    label: 'Before-trial packet',
    description: 'Your emergency backup',
    aliases: REPORT_SEARCH_ALIASES['before-trial-packet'],
    icon: 'reports',
    href: reportHref('before-trial-packet'),
  },
  {
    id: 'ribbon-counts',
    typedOnly: true,
    group: 'tools-reports',
    label: 'Ribbon counts',
    description: 'Ribbons to order and pack, after the show',
    aliases: REPORT_SEARCH_ALIASES['ribbon-counts'],
    icon: 'reports',
    href: reportHref('ribbon-counts'),
  },
];

// On Show Desk itself the link is search-only, so its day, filter and focus survive the panel
// opening (the merge in `useCurrentActions`); from any other tab it goes to Show Desk.
export const deskTool = (id: string) => (showId: string, where: CatalogueWhere) => {
  const query = `?${SHOW_DESK_TOOL_PARAM}=${encodeURIComponent(id)}`;
  return where.showHome ? query : getShowHomeHref({ showId, state: {} }) + query;
};

export const LOGISTICS_ROWS: readonly RowSpec[] = [
  {
    id: 'volunteers',
    group: 'tools-logistics',
    label: 'Volunteers',
    aliases: ['helpers', 'stewards', 'workers'],
    icon: 'volunteers',
    // Its only content is a link, so the row goes straight there (MYK9-1262).
    href: showId => `/secretary/volunteers?showId=${encodeURIComponent(showId)}`,
    secretaryOnly: true,
  },
  {
    id: 'lunch-orders',
    group: 'tools-logistics',
    label: 'Lunch orders',
    aliases: ['food', 'meals'],
    icon: 'lunch',
    href: deskTool('lunch-orders'),
  },
  {
    id: 'judge-supplies',
    group: 'tools-logistics',
    label: 'Judge supplies',
    aliases: ['supplies', 'hides', 'odor'],
    icon: 'tool',
    href: deskTool('judge-supplies'),
  },
  {
    id: 'tasks-notes',
    group: 'tools-logistics',
    label: 'Tasks and notes',
    aliases: ['to do', 'todo', 'reminders', 'add note', 'add reminder'],
    icon: 'notes',
    href: deskTool('tasks-notes'),
  },
  {
    id: 'incident-log',
    group: 'tools-logistics',
    label: 'Incident log',
    aliases: ['incident', 'complaint', 'injury', 'report an incident'],
    icon: 'incident',
    href: deskTool('incident-log'),
  },
];

/** The way to the reports the menu no longer lists (MYK9-3660); last under Printing and reports. */
export const ALL_REPORTS_ROW: RowSpec = {
  id: 'all-reports',
  group: 'tools-reports',
  label: 'More reports and labels',
  aliases: ['reports', 'all reports', 'print', 'printing'],
  icon: 'reports',
  href: showId => `/shows/${encodeURIComponent(showId)}/reports`,
};
