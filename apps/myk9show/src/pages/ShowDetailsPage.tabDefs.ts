/**
 * Tab strips for `/shows/:id` — extracted from ShowDetailsPage so the page file
 * stays under the 500-line ceiling and the counts are unit-testable.
 *
 * TWO strips live here, for two different audiences:
 * - `buildShowDetailTabDefs` — the public / exhibitor `?tab=` strip.
 * - `buildShowManagementTabDefs` — the manager's ONE row of six tabs, each of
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
  Trophy,
  ListChecks,
  ClipboardList,
  Medal,
  FileText,
  Info,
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
export function resolveResultsTabCount(query: {
  data?: readonly ClassResult[] | undefined;
  isLoading: boolean;
  isError: boolean;
}): number | undefined {
  if (query.isError) return undefined;
  if (query.isLoading || query.data === undefined) return undefined;
  return countPlacedResultGroups(query.data);
}

const SHOW_TAB_ICONS: Record<ShowTabId, LucideIcon> = {
  overview: LayoutDashboard,
  entries: ClipboardList,
  results: Medal,
  reports: FileText,
  about: Info,
};

const EXHIBITOR_TAB_ICONS: Record<ExhibitorTabId, LucideIcon> = {
  overview: LayoutDashboard,
  trials: Trophy,
  'my-entries': ClipboardList,
  classes: ListChecks,
  results: Medal,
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
  trialCount: number;
  classCount: number;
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
        case 'trials':
          return { ...base, count: input.trialCount };
        case 'my-entries':
          return {
            ...base,
            ...(input.submittedEntryProjectionIsReady
              ? { count: input.submittedEntryHistoryCount }
              : {}),
          };
        case 'classes':
          return { ...base, count: input.classCount };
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

export interface ShowManagementTabDefsInput {
  /** Entries this show has, from the ONE manager read (`secretaryEntries`). */
  catalogEntryCount: number;
  /** That read is loading or failed — the badge is omitted, never shown as 0. */
  managerEntryDataUnavailable: boolean;
  /** `undefined` while the results read is unresolved — the badge is omitted. */
  resultsCount: number | undefined;
}

/**
 * The secretary's six tabs. Badges keep the sources they had: Entries counts
 * the manager entry read the page already performed (so the badge and the body
 * below it cannot disagree — MYK9-630 AC3), Results counts released result
 * groups. Setup carries no badge: it absorbs three views with three different
 * counts, and those counts live on its own segmented control.
 */
export function buildShowManagementTabDefs(input: ShowManagementTabDefsInput): PrimaryTabDef[] {
  return MANAGER_SHOW_TABS.map(tab => {
    if (tab.id === 'entries') {
      return {
        id: tab.id,
        label: tab.label,
        icon: ClipboardList,
        ...(input.managerEntryDataUnavailable ? {} : { count: input.catalogEntryCount }),
      };
    }
    if (tab.id === 'results') {
      return {
        id: tab.id,
        label: tab.label,
        icon: Medal,
        ...(input.resultsCount === undefined ? {} : { count: input.resultsCount }),
      };
    }
    return { id: tab.id, label: tab.label, icon: SHOW_TAB_ICONS[tab.id] };
  });
}
