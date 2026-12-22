/**
 * The My Shows filter strip's counts, and what they are scoped to (MYK9-657).
 *
 * The When row and the Status row compose, and each row's COUNTS are scoped to
 * the other row's selection: a Status count answers "how many will I see if I
 * click this, within the window I picked", and a When count answers the same
 * within the status I picked. That is the right promise for a chip, but it was
 * invisible — picking Completed re-scoped every Status number without a word,
 * and a Status chip could read 0 for a status the exhibitor demonstrably holds.
 * This module states the relationship (`describeFilterScope`) and tells a
 * narrowed 0 apart from "none at all" (`statusChipCountText`).
 *
 * The derivations are pure and the hook calls them, so the composed case is
 * testable without rendering the page.
 *
 * @module MyEntriesPage/modules/entryFilterCounts
 */

import { ENTRY_STATUS_FILTER_DEFS, ENTRY_TAB_DEFS, TAB_PREDICATES } from './entryTabDefs';
import { orderMatchesStatusFilter, narrowDogsToStatus } from './statusFilterPredicate';
import { groupEntriesByShow, type MyShowGroup } from './groupEntriesByShow';
import { resolveWaitlistSurface, type WaitlistSurface } from './waitlistSurface';
import type { EntryStatusFilter, EntryTabFilter, MyEntry } from './my-entries-types';

/**
 * Count the class-entry rows the grouped list actually renders (MYK9-1147).
 * Orders are filtered first, as the list does, so a dog's class in an order the
 * filter drops is not counted.
 */
export function countVisibleClassEntries(
  entries: MyEntry[],
  status: EntryStatusFilter = 'any'
): number {
  const kept = entries.filter(entry => orderMatchesStatusFilter(entry, status));
  return narrowDogsToStatus(groupEntriesByShow(kept), status).reduce(
    (count, group) => count + group.dogs.reduce((sum, dog) => sum + dog.classes.length, 0),
    0
  );
}

/** Class-entry rows across already-grouped shows that the status filter keeps. */
function countGroupedClassEntries(groups: MyShowGroup[], status: EntryStatusFilter): number {
  return narrowDogsToStatus(groups, status).reduce(
    (count, group) => count + group.dogs.reduce((sum, dog) => sum + dog.classes.length, 0),
    0
  );
}

/**
 * `countVisibleClassEntries` for every status at once, from ONE grouping.
 *
 * Grouping the whole list and narrowing each class row by its own status keeps
 * exactly the rows that filtering the orders first would: an order survives a
 * status only when one of its class rows matches, and `narrowDogsToStatus`
 * drops the rest (MYK9-1210).
 */
function countClassEntriesByStatus(entries: MyEntry[]): Record<EntryStatusFilter, number> {
  const groups = groupEntriesByShow(entries);
  return {
    any: countGroupedClassEntries(groups, 'any'),
    pending: countGroupedClassEntries(groups, 'pending'),
    accepted: countGroupedClassEntries(groups, 'accepted'),
    waitlist: countGroupedClassEntries(groups, 'waitlist'),
  };
}

/** The wait-list position facts the Waitlist chip folds in beside entries. */
export interface WaitlistPositionFacts {
  activePositionCount: number;
  displayedPositionCount: number;
  isLoadingPositions: boolean;
  isScoped: boolean;
}

/**
 * Per-status counts WITHIN one When window, plus the wait-list surface for
 * that window. The `waitlist` chip is the one count not derived from entries
 * alone — `waitlist_entries` positions ride along through
 * `resolveWaitlistSurface`, the same rule the positions section reads.
 */
export function deriveStatusCounts(
  entries: MyEntry[],
  tab: EntryTabFilter,
  selectedStatus: EntryStatusFilter,
  now: Date,
  positions: WaitlistPositionFacts
): { counts: Record<EntryStatusFilter, number>; surface: WaitlistSurface } {
  const inTab = entries.filter(entry => TAB_PREDICATES[tab](entry, now));
  const byStatus = countClassEntriesByStatus(inTab);
  const waitlistEntries = byStatus.waitlist;
  const surface = resolveWaitlistSurface({
    waitlistEntryCount: waitlistEntries,
    ...positions,
    selectedTab: tab,
    selectedStatus,
  });
  return {
    counts: {
      any: byStatus.any + (surface.chipCount - waitlistEntries),
      pending: byStatus.pending,
      accepted: byStatus.accepted,
      waitlist: surface.chipCount,
    },
    surface,
  };
}

/**
 * Per-window counts WITHIN one status. `positionCount` is the wait-list
 * positions that belong on All and Upcoming (never Completed) under this
 * status; the caller decides it, because only it knows the scope.
 *
 * A position has no `MyEntry` row, so it renders in its own section below
 * the show list rather than as a row inside it (MYK9-417). Folding it into a
 * badge's count is therefore only honest when it is the ONLY thing that
 * badge describes — a real order under the same tab already has its own row
 * in the list the badge sits above, and adding the position on top would
 * count something the list underneath does not contain (MYK9-804: an
 * exhibitor read "All 8" over a 7-row list and took the extra one for a
 * missing entry, when it was a wait-list position rendered elsewhere on the
 * page). So the position only stands in for an otherwise-EMPTY tab.
 */
export function deriveTabCounts(
  entries: MyEntry[],
  status: EntryStatusFilter,
  now: Date,
  positionCount: number
): Record<EntryTabFilter, number> {
  const statusFiltered = entries.filter(entry => orderMatchesStatusFilter(entry, status));
  return Object.fromEntries(
    ENTRY_TAB_DEFS.map(tab => {
      const realCount = countVisibleClassEntries(
        statusFiltered.filter(entry => TAB_PREDICATES[tab.id](entry, now)),
        status
      );
      const admitsPositions = tab.id !== 'completed';
      const count = admitsPositions && realCount === 0 ? realCount + positionCount : realCount;
      return [tab.id, count];
    })
  ) as Record<EntryTabFilter, number>;
}

function tabLabel(tab: EntryTabFilter): string {
  return ENTRY_TAB_DEFS.find(def => def.id === tab)?.label ?? tab;
}

function statusLabel(status: EntryStatusFilter): string {
  return ENTRY_STATUS_FILTER_DEFS.find(def => def.id === status)?.label ?? status;
}

/**
 * The visible count on a Status chip. A 0 inside a narrowing When window,
 * for a status the exhibitor HAS in another window, says where it is 0
 * ("0 in Completed"), so it cannot read as "you have none of these".
 */
export function statusChipCountText(
  status: EntryStatusFilter,
  count: number,
  countAcrossAllWindows: number,
  tab: EntryTabFilter
): string {
  if (count === 0 && tab !== 'all' && status !== 'any' && countAcrossAllWindows > 0) {
    return `0 in ${tabLabel(tab)}`;
  }
  return String(count);
}

/**
 * One plain sentence under the strip saying which row's counts the other row
 * is narrowing, or null when neither narrows (All + Any status).
 */
export function describeFilterScope(
  tab: EntryTabFilter,
  status: EntryStatusFilter,
  /** False when the When row is not on screen (MYK9-3294): there are no When counts to explain. */
  timeRowShown = true
): string | null {
  const parts: string[] = [];
  if (tab !== 'all') {
    parts.push(`Status counts are for ${tabLabel(tab).toLowerCase()} shows only.`);
  }
  if (status !== 'any' && timeRowShown) {
    parts.push(`When counts are for ${statusLabel(status).toLowerCase()} entries only.`);
  }
  return parts.length > 0 ? parts.join(' ') : null;
}
