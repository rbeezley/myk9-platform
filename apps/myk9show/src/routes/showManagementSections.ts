/**
 * The secretary show page is ONE row of six tabs, and every tab is a real page
 * (MYK9-630 phase 2; `docs/plan-secretary-show-actions.md`). Show Desk (id
 * `overview`) is `/shows/:id` itself -- the secretary's show home, which absorbed
 * Setup and Show Day (MYK9-957, `docs/plan-secretary-show-home.md`); the other
 * four are children. About (MYK9-1683) is the read-only facts-and-publishing tab.
 *
 * This file is the single source of that row: the tab strip, the router's
 * child routes, the legacy redirects and the actions registry all read it, so
 * a seventh tab cannot appear in one of them and not the others.
 */

/** Manager tab ids: the secretary's five, which are real child routes of `/shows/:id`. */
export const SHOW_TAB_IDS = [
  'overview',
  'attention',
  'entries',
  'results',
  'reports',
  'about',
] as const;

export type ShowTabId = (typeof SHOW_TAB_IDS)[number];

/**
 * The exhibitor's `?tab=` strip ids. They are NOT routes (no path), and two of
 * them (`overview`, `results`) share a word with a manager id: that is why a
 * tab is identified by audience AND id, never by id alone (MYK9-634).
 */
export const EXHIBITOR_TAB_IDS = ['my-entries', 'schedule', 'results', 'info'] as const;

export type ExhibitorTabId = (typeof EXHIBITOR_TAB_IDS)[number];

export type ShowManagementSectionPath = 'attention' | 'entries' | 'results' | 'reports' | 'about';

/** Who a tab, and the section route behind it, is for. Admission is decided by the viewer. */
export type ShowTabAudience = 'manager' | 'exhibitor';

export interface ManagerTabDef {
  audience: 'manager';
  id: ShowTabId;
  label: string;
  /** Path segment under `/shows/:id`; empty string for Show Desk. */
  path: '' | ShowManagementSectionPath;
}

export interface ExhibitorTabDef {
  audience: 'exhibitor';
  id: ExhibitorTabId;
  label: string;
  /** The exhibitor strip is `?tab=`, not a route. */
  path: null;
  /** Hidden from a signed-out visitor (My Entries). */
  requiresSignIn?: true;
}

export type ShowTabDef = ManagerTabDef | ExhibitorTabDef;

/**
 * Every tab, each with its audience. Within one audience the order is the strip's
 * order (owner, 2026-10-02: Setup and Show Day folded into Show Desk; 2026-11-03:
 * About). The exhibitor's four are `docs/plan-show-page-four-tabs.md` (MYK9-3463).
 */
export const SHOW_TABS: readonly ShowTabDef[] = [
  { audience: 'manager', id: 'overview', label: 'Show Desk', path: '' },
  // MYK9-3254: the one place for everything outstanding; replaces the Show Desk strip and the
  // Show tools count.
  { audience: 'manager', id: 'attention', label: 'Needs Attention', path: 'attention' },
  { audience: 'manager', id: 'entries', label: 'Entry Forms', path: 'entries' },
  // MYK9-2693: labelled Finish; the id and the `results` address stay.
  { audience: 'manager', id: 'results', label: 'Finish', path: 'results' },
  { audience: 'manager', id: 'reports', label: 'Reports', path: 'reports' },
  { audience: 'manager', id: 'about', label: 'Details', path: 'about' },
  {
    audience: 'exhibitor',
    id: 'my-entries',
    label: 'My Entries',
    path: null,
    requiresSignIn: true,
  },
  { audience: 'exhibitor', id: 'schedule', label: 'Schedule', path: null },
  { audience: 'exhibitor', id: 'results', label: 'Results', path: null },
  { audience: 'exhibitor', id: 'info', label: 'Show Info', path: null },
];

/** A link that opens at one of the Schedule tab's sections: `#trials` or `#classes`. */
const SCHEDULE_HASHES: readonly string[] = ['#trials', '#classes'];

/**
 * Where an exhibitor's old link lands now (MYK9-3463), or `undefined` when it needs no change.
 * The retired ids are Overview, Trials, Classes and Details; a `#trials` / `#classes` anchor is
 * on the Schedule tab, so a link carrying only the anchor goes there too.
 */
export function resolveRetiredExhibitorTab(
  tab: string | null,
  hash: string
): { tab: ExhibitorTabId; hash: string } | undefined {
  const scheduleHash = SCHEDULE_HASHES.includes(hash) ? hash : undefined;
  switch (tab) {
    case null:
      return scheduleHash ? { tab: 'schedule', hash: scheduleHash } : undefined;
    case 'trials':
      return { tab: 'schedule', hash: '#trials' };
    case 'classes':
      return { tab: 'schedule', hash: '#classes' };
    case 'overview':
    case 'details':
      return scheduleHash ? { tab: 'schedule', hash: scheduleHash } : { tab: 'info', hash };
    default:
      return undefined;
  }
}

/** The tabs of one audience, in strip order. */
export function showTabsFor<A extends ShowTabAudience>(
  audience: A
): readonly Extract<ShowTabDef, { audience: A }>[] {
  return SHOW_TABS.filter(
    (tab): tab is Extract<ShowTabDef, { audience: A }> => tab.audience === audience
  );
}

/** The manager's row. */
export const MANAGER_SHOW_TABS = showTabsFor('manager');

/** The exhibitor's `?tab=` strip. */
export const EXHIBITOR_SHOW_TABS = showTabsFor('exhibitor');

/** The manager tabs that are child routes of `/shows/:id` (Show Desk is the index). */
export const SHOW_MANAGEMENT_SECTIONS: readonly {
  id: ShowTabId;
  label: string;
  path: ShowManagementSectionPath;
  audience: ShowTabAudience;
}[] = MANAGER_SHOW_TABS.filter(
  (tab): tab is ManagerTabDef & { path: ShowManagementSectionPath } => tab.path !== ''
);

/**
 * Every URL the five-link row and the old section nav ever produced, and the
 * tab it now lands on. Bookmarks, the sidebar, e2e specs and the phase-1
 * actions registry all still emit these, so each one stays a real route that
 * redirects rather than a 404.
 *
 * `submit-results` carries a query param instead of its own route: Submit
 * Results is a STEP inside Results now, not a peer of it.
 */
export interface LegacyShowSectionTarget {
  /** Tab path; '' is the show home (Show Desk). */
  path: '' | ShowManagementSectionPath;
  search?: Record<string, string>;
  /** Rewrite the retired Setup tab's own params (`legacySetupToHomeSearch`). */
  fromSetup?: true;
}

export const LEGACY_SHOW_SECTION_REDIRECTS: Readonly<Record<string, LegacyShowSectionTarget>> = {
  // MYK9-957: Show Day and Setup are the home now. The cockpit's own params
  // (day, filter, focus, anchor, tool, view) ride along unchanged.
  'show-day': { path: '' },
  'show-desk': { path: '' },
  setup: { path: '', fromSetup: true },
  'entry-management': { path: 'entries' },
  'results-control': { path: 'results' },
  'submit-results': { path: 'results', search: { step: 'submit' } },
};

/**
 * `?tab=` forms the show page used to write into the address bar, and the tab
 * each one is now. A MANAGER arriving with one is redirected into the matching
 * page; an exhibitor keeps their own `?tab=` strip, which this map never
 * touches (see `ShowDetailsPage`).
 */
export const LEGACY_SHOW_TAB_PARAM_REDIRECTS: Readonly<
  Record<string, { path: '' | ShowManagementSectionPath; search?: Record<string, string> }>
> = {
  overview: { path: '' },
  map: { path: '' },
  trials: { path: '' },
  classes: { path: '', search: { select: 'classes' } },
  'my-entries': { path: 'entries' },
  results: { path: 'results' },
};

/**
 * Where a `?tab=` link lands, by audience. A manager is redirected into the
 * matching page; an exhibitor stays on the `?tab=` strip (her retired ids go through
 * `resolveRetiredExhibitorTab`), so this returns `undefined` for her.
 */
export function resolveLegacyTabTarget(
  audience: ShowTabAudience,
  tab: string | null
): { path: '' | ShowManagementSectionPath; search?: Record<string, string> } | undefined {
  if (audience !== 'manager' || !tab) return undefined;
  return LEGACY_SHOW_TAB_PARAM_REDIRECTS[tab];
}

/**
 * Every child route path `publicRoutes.tsx` mounts under `/shows/:id` — the
 * tabs, which render behind `ShowManagementSectionRoute`, plus the legacy URLs
 * that redirect into them (the retired Class Management `classes/:trialId` among
 * them), which render their redirect bare.
 *
 * It is the list, not a summary of it: the wizard-surface blocklist and the
 * actions registry's shell predicate both read it, and both were wrong about
 * `classes/:trialId` when they carried their own copies.
 */
export const SHOW_MANAGEMENT_CHILD_ROUTE_PATHS: readonly string[] = [
  ...SHOW_MANAGEMENT_SECTIONS.map(section => section.path),
  ...Object.keys(LEGACY_SHOW_SECTION_REDIRECTS),
  'classes/:trialId',
  'classes/:trialId/create',
];

/** First segment of each of those, for predicates that match on the segment. */
export const SHOW_SHELL_CHILD_SEGMENTS: readonly string[] = [
  ...new Set(SHOW_MANAGEMENT_CHILD_ROUTE_PATHS.map(path => path.split('/')[0]!)),
];
