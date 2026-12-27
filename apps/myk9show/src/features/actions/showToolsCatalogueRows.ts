import {
  getShowEditHref,
  type ShowEditFocus,
  type ShowEditTab,
} from '@/components/shows/showEditRoutes';
import {
  SETUP_CARD_PARAM,
  SETUP_SHORTCUT_NAMES,
} from '@/features/setup-shortcuts/setupShortcutNames';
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
  /** Found by typing only: the Show Desk card and "Set up your show" list it (MYK9-3656). */
  typedOnly?: true;
  /** The row is for the trial secretary; a club admin sees it grey with the reason. */
  secretaryOnly?: true;
}

// The Edit show panel opens over the tab she is on (search-only) where the shell is mounted.
export const editTab =
  (tab: ShowEditTab, focus?: ShowEditFocus) =>
  (showId: string, where: CatalogueWhere): string => {
    const href = getShowEditHref(showId, tab, focus);
    return where.shellMounted ? href.slice(href.indexOf('?')) : href;
  };
export const reportHref = (report: string) => (showId: string) =>
  `/shows/${encodeURIComponent(showId)}/reports?report=${report}`;

/**
 * MYK9-3656. One listed row opens the Show Desk setup card; the card's jobs that had no row are
 * found by typing only, so the menu does not grow by one row per setting.
 */
export const SETUP_CARD_ROW: RowSpec = {
  id: 'setup-card',
  group: 'tools-setup',
  label: 'Set up your show',
  description: 'Judges, fees, limits, premium and venue in one place',
  aliases: ['setup', 'set up', 'getting started'],
  icon: 'edit',
  href: (showId, where) => {
    const query = `?${SETUP_CARD_PARAM}=open`;
    return where.showHome ? query : getShowHomeHref({ showId, state: {} }) + query;
  },
};
export const OFFICIALS_ROW: RowSpec = {
  id: 'officials',
  typedOnly: true,
  group: 'tools-setup',
  label: SETUP_SHORTCUT_NAMES.officials,
  description: 'Trial secretary and chair',
  aliases: ['secretary', 'chair', 'chairman', 'trial chair'],
  icon: 'members',
  href: editTab('personnel'),
};
export const ENTRY_DATES_ROW: RowSpec = {
  id: 'entry-dates',
  typedOnly: true,
  group: 'tools-setup',
  label: SETUP_SHORTCUT_NAMES.entryDates,
  description: 'When entries open and close',
  aliases: ['opening date', 'open entries', 'entry period'],
  icon: 'edit',
  href: editTab('basic', 'entry-dates'),
};
export const SHOW_ENTRY_LIMIT_ROW: RowSpec = {
  id: 'show-entry-limit',
  typedOnly: true,
  group: 'tools-setup',
  label: SETUP_SHORTCUT_NAMES.entryLimit,
  description: 'The most entries the whole show takes',
  aliases: ['max entries', 'total entries', 'show limit'],
  icon: 'entry-forms',
  href: editTab('fees', 'show-entry-limit'),
};
export const PREMIUM_AND_VENUE_ROWS: readonly RowSpec[] = [
  {
    id: 'premium-list',
    typedOnly: true,
    group: 'tools-setup',
    label: SETUP_SHORTCUT_NAMES.premium,
    description: 'Ours, or publish your own',
    aliases: ['premium', 'own premium', 'we publish our own premium list'],
    icon: 'premium',
    href: editTab('venue', 'own-premium'),
  },
  {
    id: 'venue-policies',
    typedOnly: true,
    group: 'tools-setup',
    label: SETUP_SHORTCUT_NAMES.venue,
    description: 'Map pin, Wi-Fi and withdrawal policy',
    aliases: ['venue', 'policies', 'map', 'wifi', 'wi-fi', 'withdrawal policy'],
    icon: 'edit',
    href: editTab('venue', 'venue-map'),
  },
];

/** Rows added after the first catalogue (MYK9-3150), kept apart so the catalogue file stays small. */
export const SETUP_AND_REPORT_EXTRA_ROWS: readonly RowSpec[] = [
  {
    id: 'day-of-entries',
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
    description: 'Judge, check-in and score sheets by trial. Your emergency backup',
    aliases: REPORT_SEARCH_ALIASES['before-trial-packet'],
    icon: 'reports',
    href: reportHref('before-trial-packet'),
  },
  {
    id: 'ribbon-counts',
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
