import { getShowEditHref, type ShowEditFocus } from '@/components/shows/showEditRoutes';
import { REPORT_SEARCH_ALIASES } from '@/lib/reports/reportSearchAliases';
import type { ShowCatalogueGroupId } from './showToolsCatalogue';
import type { ActionIconName } from './actionRegistry';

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
