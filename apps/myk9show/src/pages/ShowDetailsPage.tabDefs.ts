/**
 * Tab strips for `/shows/:id` — extracted from ShowDetailsPage so the page file
 * stays under the 500-line ceiling and the counts are unit-testable.
 *
 * TWO strips live here, for two different audiences:
 * - `buildShowDetailTabDefs` — the public / exhibitor `?tab=` strip.
 * - `buildShowManagementTabDefs` — the manager's ONE row of tabs, each of
 *   which is a real page (MYK9-630 phase 2). A manager has no `?tab=` strip at
 *   all, so the manager-only Entries and Show Map tabs are gone from the first
 *   builder. Phase 3 removed the last of them: club admins are managers now,
 *   so nobody with `canManageShow` renders the exhibitor strip and its
 *   club-admin-only "Show Map" tab was unreachable.
 *
 * Every badge here is derived from the same data its panel renders. The
 * Results badge in particular must agree with the Podium panel: both count the
 * result groups returned by `useShowResults`, which reads
 * `view_public_entry_results` so unreleased placements never arrive (MYK9-419).
 */

import {
  LayoutDashboard,
  ClipboardList,
  CalendarDays,
  Medal,
  FileText,
  Info,
  BellRing,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  EXHIBITOR_SHOW_TABS,
  MANAGER_SHOW_TABS,
  type ExhibitorTabId,
  type ShowTabId,
} from '@/routes/showManagementSections';
import { type PrimaryTabDef } from '@/components/common/PrimaryTabs';
import type { ClassResult } from '@/hooks/queries/useShowResults';

/**
 * Result groups the Results tab will actually render as a podium — the same
 * `placements.length > 0` split PodiumContent uses. A group whose placements
 * were withheld by the release gate never reaches us, so it is not counted.
 */
export function countPlacedResultGroups(results: readonly ClassResult[] | undefined): number {
  if (!results) return 0;
  return results.filter(cls => cls.placements.length > 0).length;
}

/**
 * Resolve the Results badge. While the query is unresolved (loading, or it
 * failed) we return `undefined` so no badge renders at all — a confident `0`
 * over an unresolved read is the "disabled query reads as zero" trap.
 */
export function resolveResultsTabCount(
  query: {
    data?: readonly ClassResult[] | undefined;
    isLoading: boolean;
    isError: boolean;
  },
  showStatus?: string | undefined
): number | undefined {
  // The public results view drops cancelled shows, so its 0 is not a count of runs (MYK9-3498).
  if (showStatus === 'cancelled' || query.isError) return undefined;
  if (query.isLoading || query.data === undefined) return undefined;
  return countPlacedResultGroups(query.data);
}

const SHOW_TAB_ICONS: Record<ShowTabId, LucideIcon> = {
  overview: LayoutDashboard,
  attention: BellRing,
  entries: ClipboardList,
  results: Medal,
  reports: FileText,
  about: Info,
};

const EXHIBITOR_TAB_ICONS: Record<ExhibitorTabId, LucideIcon> = {
  'my-entries': ClipboardList,
  schedule: CalendarDays,
  results: Medal,
  info: Info,
};

/**
 * The exhibitor's `?tab=` ids a viewer may open, from the one audience-annotated
 * tab list (`SHOW_TABS`). `useUrlTab` falls back to the default for any other.
 */
export function allowedExhibitorTabIds(isAuthenticated: boolean): ExhibitorTabId[] {
  return EXHIBITOR_SHOW_TABS.filter(tab => isAuthenticated || !tab.requiresSignIn).map(
    tab => tab.id
  );
}

export interface ShowDetailTabDefsInput {
  isAuthenticated: boolean;
  submittedEntryHistoryCount: number;
  submittedEntryProjectionIsReady: boolean;
  /** `undefined` while the results read is unresolved — the badge is omitted. */
  resultsCount: number | undefined;
}

export function buildShowDetailTabDefs(input: ShowDetailTabDefsInput): PrimaryTabDef[] {
  return EXHIBITOR_SHOW_TABS.filter(tab => input.isAuthenticated || !tab.requiresSignIn).map(
    (tab): PrimaryTabDef => {
      const base = { id: tab.id, label: tab.label, icon: EXHIBITOR_TAB_ICONS[tab.id] };
      switch (tab.id) {
        case 'my-entries':
          return {
            ...base,
            ...(input.submittedEntryProjectionIsReady
              ? { count: input.submittedEntryHistoryCount }
              : {}),
          };
        case 'results':
          return {
            ...base,
            ...(input.resultsCount === undefined ? {} : { count: input.resultsCount }),
          };
        default:
          return base;
      }
    }
  );
}

/**
 * The secretary's tabs. Entry Forms carries no badge (MYK9-3247: it counted entries while
 * its list shows forms, and Needs Attention owns the one count). Finish carries no badge: a count of
 * released result groups reads as zero work left before any class posts (MYK9-2961). Setup carries no badge: it absorbs three views with three different
 * counts, and those counts live on its own segmented control.
 */
export function buildShowManagementTabDefs(): PrimaryTabDef[] {
  return managementTabDefs().map(def => ({ ...def, tourId: `tab-${def.id}` }));
}

function managementTabDefs(): PrimaryTabDef[] {
  return MANAGER_SHOW_TABS.map(tab => {
    if (tab.id === 'entries') {
      return {
        id: tab.id,
        label: tab.label,
        icon: ClipboardList,
        // MYK9-3247: no count. It was the number of ENTRIES (13) on a tab whose list shows FORMS
        // (2), so it read as "13 things to do". Needs Attention carries the one count.
      };
    }
    if (tab.id === 'attention') {
      // Its count arrives after the first paint and goes away at zero: keep its room either way
      // so the strip never changes height (owner, 2026-12-21: no layout shift on count load).
      return { id: tab.id, label: tab.label, icon: SHOW_TAB_ICONS[tab.id], reserveCount: true };
    }
    return { id: tab.id, label: tab.label, icon: SHOW_TAB_ICONS[tab.id] };
  });
}
