/**
 * List, scope and stats hook for MyEntriesPage.
 *
 * My Shows has no filter strip since MYK9-3433 (Version D): its sections (Today,
 * Upcoming shows, Past shows) do that job. Old `?tab=` / `?status=` links show
 * the whole list. Only a receipt scope (`?showId=&entryIds=`) narrows it.
 * @module MyEntriesPage/hooks
 */

import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { isPendingEntry } from '@/utils/entryPredicates';
import { type EntryBalanceSummary } from '@/features/payments/entryBalanceSummary';
import { computeMyEntriesShowProgressStats, isCompletedEntry } from './myEntriesStats.helpers';
import {
  applyEntryScope,
  clearEntryScopeParams,
  parseEntryScope,
  type EntryScopeMatch,
} from './entryScopeFilter';
import { resolveWaitlistSurface, type WaitlistSurface } from './waitlistSurface';
import type { MyEntry, MyEntryStats } from './my-entries-types';
import { isExhibitorInEntry } from './exhibitorInEntry';

interface UseMyEntriesFiltersProps {
  entries: MyEntry[];
  /**
   * Amount-due summary computed from the RAW ungrouped rows (see
   * `useMyEntriesData`'s `balanceSummary`) — the same money math My Payments
   * uses, and already carrying its `kind` from the one gate.
   *
   * REQUIRED. It used to be optional, falling back to `summarizeEntryBalances`
   * over the grouped `entries`: an ungated summary, born `kind: 'known'`, on a
   * page whose rule is one derivation and one gate. The page has always passed
   * it, so the arm was dead — but a second caller would have silently got
   * unconfirmed money stated as fact (MYK9-629 round 2).
   */
  balanceSummary: EntryBalanceSummary;
  /**
   * Rows the wait-list positions section would render (`waitlist_entries`, a
   * source the `entries` table knows nothing about, MYK9-417), including a
   * terminal offer a `?waitlistOffer=` deep link pulled in to explain.
   */
  displayedWaitlistPositionCount?: number;
  /** The positions query is still in flight, so its count proves nothing yet. */
  waitlistPositionsLoading?: boolean;
}

interface UseMyEntriesFiltersReturn {
  /** The entries the list renders: every entry, or the receipt scope's. Sorted by show date. */
  filteredEntries: MyEntry[];
  entryStats: MyEntryStats;
  /**
   * How the inbound `?showId=/?entryIds=` scope resolved. `kind: 'none'` is the
   * ordinary unscoped visit; anything else means the list below is narrower
   * than the exhibitor's full set and the page owes them a banner saying so.
   */
  scopeMatch: EntryScopeMatch;
  /** Drop the scope params, returning the page to the exhibitor's full list. */
  clearScope: () => void;
  /**
   * Whether the positions section renders and whether an empty list may show
   * its empty state, from one rule (`resolveWaitlistSurface`).
   */
  waitlistSurface: WaitlistSurface;
}

/**
 * Hook for filtering and computing statistics on entries
 */
export function useMyEntriesFilters({
  entries,
  balanceSummary,
  displayedWaitlistPositionCount = 0,
  waitlistPositionsLoading = false,
}: UseMyEntriesFiltersProps): UseMyEntriesFiltersReturn {
  const [searchParams, setSearchParams] = useSearchParams();

  // Inbound scope from My Payments' per-row Receipt link (`?showId=&entryIds=`).
  //
  // `entryStats` deliberately does NOT narrow: the stats are a page-level
  // summary of everything the exhibitor owes and has entered, and scoping them
  // would make "Amount due" disagree with My Payments for as long as the scope
  // is on — the exact contradiction #1697 closed.
  const scopeMatch = useMemo(
    () => applyEntryScope(entries, parseEntryScope(searchParams)),
    [entries, searchParams]
  );
  const scopedEntries = scopeMatch.entries;

  const clearScope = useCallback(() => {
    setSearchParams(clearEntryScopeParams(new URLSearchParams(searchParams)), { replace: true });
  }, [searchParams, setSearchParams]);

  const filteredEntries = useMemo(() => {
    // One `now` for the whole derivation, so every entry is judged at the same instant.
    const now = new Date();
    const sorted = [...scopedEntries];
    // Still-ahead entries first (nearest date at top), then finished ones (most recent first).
    // A show running today sorts as still ahead; a scored entry sorts as done.
    sorted.sort((a, b) => {
      const aUpcoming = !isCompletedEntry(a, now);
      const bUpcoming = !isCompletedEntry(b, now);
      if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
      // An undated show (unreadable draft, MYK9-1147) sorts after the dated ones.
      if (!a.showDate || !b.showDate) {
        return a.showDate ? -1 : b.showDate ? 1 : 0;
      }
      return aUpcoming
        ? a.showDate.getTime() - b.showDate.getTime()
        : b.showDate.getTime() - a.showDate.getTime();
    });
    return sorted;
  }, [scopedEntries]);

  const entryStats = useMemo<MyEntryStats>(() => {
    const now = new Date();
    const accepted = entries.filter(isExhibitorInEntry);
    const pending = entries.filter(isPendingEntry);
    // Fees are NOT derived from this: `resolvedBalanceSummary` below runs its
    // own show-date math, because a scored entry at a show that has not
    // happened yet can still owe an entry fee.
    const currentEntries = entries.filter(entry => !isCompletedEntry(entry, now));
    const currentAcceptedEntries = currentEntries.filter(isExhibitorInEntry);
    const currentPendingEntries = currentEntries.filter(isPendingEntry);
    // Date-aware, distinct-show counts (see myEntriesStats.helpers). A multi-day
    // show running today counts as upcoming, not past, matching the Show Today banner.
    const showProgressStats = computeMyEntriesShowProgressStats(entries, now);
    const paidEntries = entries.filter(e => e.paymentStatus !== PaymentStatus.PENDING);
    const unpaidEntries = entries.filter(e => e.paymentStatus === PaymentStatus.PENDING);
    const acceptedPaid = accepted.filter(e => e.paymentStatus !== PaymentStatus.PENDING);
    const acceptedUnpaid = accepted.filter(e => e.paymentStatus === PaymentStatus.PENDING);
    const needsAction = entries.filter(
      e => e.entryStatus === EntryStatus.PENDING || e.paymentStatus === PaymentStatus.PENDING
    );

    const totalFees = entries.reduce((sum, entry) => sum + entry.totalFee, 0);
    const paidFees = paidEntries.reduce((sum, e) => sum + e.totalFee, 0);
    const unpaidFees = unpaidEntries.reduce((sum, e) => sum + e.totalFee, 0);
    // The caller's summary, always: it is derived from the raw ungrouped rows
    // (matching My Payments exactly) and it already carries its `kind` from the
    // one gate. There is no local fallback to re-derive money without one.
    const currentFees = balanceSummary.currentFeesCents / 100;
    const currentAmountDue = balanceSummary.amountDueCents / 100;

    return {
      total: entries.length,
      accepted: accepted.length,
      pending: pending.length,
      upcoming: showProgressStats.upcomingEntries,
      completedShows: showProgressStats.completedShows,
      upcomingShows: showProgressStats.upcomingShows,
      currentAcceptedEntries: currentAcceptedEntries.length,
      currentPendingEntries: currentPendingEntries.length,
      acceptedPaid: acceptedPaid.length,
      acceptedUnpaid: acceptedUnpaid.length,
      needsAction: needsAction.length,
      currentFees,
      currentAmountDue,
      totalFees,
      paidFees,
      unpaidFees,
      acceptedPercent:
        entries.length > 0 ? Math.round((accepted.length / entries.length) * 100) : 0,
      paidPercent: totalFees > 0 ? Math.round((paidFees / totalFees) * 100) : 0,
      needsActionPercent:
        entries.length > 0 ? Math.round((needsAction.length / entries.length) * 100) : 0,
    };
  }, [entries, balanceSummary]);

  const isScoped = scopeMatch.kind !== 'none' && scopeMatch.kind !== 'unmatched';
  const waitlistSurface = useMemo(
    () =>
      resolveWaitlistSurface({
        displayedPositionCount: displayedWaitlistPositionCount,
        isLoadingPositions: waitlistPositionsLoading,
        isScoped,
      }),
    [displayedWaitlistPositionCount, waitlistPositionsLoading, isScoped]
  );

  return {
    filteredEntries,
    entryStats,
    scopeMatch,
    clearScope,
    waitlistSurface,
  };
}
