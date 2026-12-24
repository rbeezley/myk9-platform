import { createElement, type ReactNode } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { useMyEntriesFilters } from './useMyEntriesFilters';
import type { EntryClass, MyEntry } from './my-entries-types';
import {
  summarizeEntryBalances,
  type EntryBalanceSummary,
} from '@/features/payments/entryBalanceSummary';

// The hook reads `new Date()` internally; pin the clock so the test is
// deterministic regardless of when it runs.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 2, 12, 0, 0)); // Jun 2 2026, noon local
});
afterEach(() => {
  vi.useRealTimers();
});

function makeEntry(overrides: Partial<MyEntry>): MyEntry {
  const entry: MyEntry = {
    id: 'entry',
    registrationId: 'reg',
    showId: 'show',
    showName: 'Show',
    showDate: new Date(2026, 5, 2),
    location: { venue: '', city: '', state: '' },
    dogName: 'Dog',
    dogId: 'dog',
    classes: [],
    dogs: [],
    totalFee: 0,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date(2026, 4, 1),
    lastUpdated: new Date(2026, 4, 1),
    ...overrides,
  };
  // Counters now describe the actual rendered class rows, so fixtures must
  // carry the dog/class shape the real mapper and grouping always provide.
  if (entry.classes.length === 0) {
    entry.classes = [
      {
        ...makeClass(
          entry.id,
          entry.entryStatus === EntryStatus.COMPLETED || entry.entryStatusKind === 'completed'
        ),
        entryStatus: entry.entryStatus,
        ...(entry.entryStatusKind && { entryStatusKind: entry.entryStatusKind }),
      },
    ];
  }
  if (entry.dogs.length === 0) {
    entry.dogs = [
      {
        id: entry.id,
        dogId: entry.dogId,
        dogName: entry.dogName,
        classes: entry.classes,
        entryStatus: entry.entryStatus,
      },
    ];
  }
  return entry;
}

// A multi-day show that started before today but is still running (ends in the
// future) must behave like the summary cards: upcoming, not completed.
const runningTodayShow = makeEntry({
  id: 'running',
  showId: 'running-show',
  showDate: new Date(2026, 4, 31), // started May 31
  showEndDate: new Date(2026, 5, 14), // ends Jun 14 (well after "now")
  entryStatus: EntryStatus.ACCEPTED,
});

const endedShow = makeEntry({
  id: 'ended',
  showId: 'ended-show',
  showDate: new Date(2026, 4, 14),
  showEndDate: new Date(2026, 4, 16), // ended May 16
  entryStatus: EntryStatus.ACCEPTED,
});

/**
 * The receipt scope is read from the URL, so the hook needs
 * a router. `at` seeds the starting URL, which is how the deep-link tests drive
 * it. Renamed from a bare `renderHook` call so every test goes through one place.
 */
function renderFilters(
  props: Omit<Parameters<typeof useMyEntriesFilters>[0], 'balanceSummary'> & {
    balanceSummary?: EntryBalanceSummary;
  },
  at = '/exhibitor/entries'
) {
  // `balanceSummary` is REQUIRED of the hook now (MYK9-629 round 2): the page
  // always passes one, and the old optional fallback re-derived an UNGATED
  // summary. These tests construct `MyEntry[]` with no raw-row source, so the
  // helper derives the same summary the hook used to derive internally — the
  // arithmetic every case below asserts is unchanged, only its provenance is
  // now explicit and in one place.
  const resolved = {
    ...props,
    balanceSummary: props.balanceSummary ?? summarizeEntryBalances(props.entries),
  };
  return renderHook(() => useMyEntriesFilters(resolved), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(MemoryRouter, { initialEntries: [at] }, children),
  });
}

// A class row as `groupEntriesByOrder` produces it. `scored` drives both the
// row status and its display kind, mirroring the DB's completed/completed pair.
function makeClass(id: string, scored: boolean): EntryClass {
  return {
    id,
    name: `Class ${id}`,
    number: id,
    fee: 0,
    status: 'entered',
    entryStatus: scored ? EntryStatus.COMPLETED : EntryStatus.ACCEPTED,
    entryStatusKind: scored ? 'completed' : 'accepted',
    // Real scored rows always carry is_scored — verified across every
    // 'completed' row on the project. The canonical accounting rules read it
    // rather than the lifecycle status, so a fixture without it is not a row
    // the app can actually produce.
    isScored: scored,
    resultStatus: scored ? 'qualified' : undefined,
  };
}

describe('useMyEntriesFilters stats', () => {
  it('derives current summary counts while retaining past outstanding balances', () => {
    const acceptedUnpaidCurrent = makeEntry({
      id: 'accepted-unpaid-current',
      showId: 'accepted-unpaid-show',
      showDate: new Date(2026, 5, 9),
      entryStatus: EntryStatus.ACCEPTED,
      paymentStatus: PaymentStatus.PENDING,
      totalFee: 25,
    });
    const acceptedPaidCurrent = makeEntry({
      id: 'accepted-paid-current',
      showId: 'accepted-paid-show',
      showDate: new Date(2026, 5, 10),
      entryStatus: EntryStatus.ACCEPTED,
      paymentStatus: PaymentStatus.PAID_ONLINE,
      totalFee: 10,
    });
    const pendingReviewCurrent = makeEntry({
      id: 'pending-review-current',
      showId: 'pending-review-show',
      showDate: new Date(2026, 5, 11),
      entryStatus: EntryStatus.PENDING,
      paymentStatus: PaymentStatus.PENDING,
      totalFee: 30,
    });
    const waitlistCurrent = makeEntry({
      id: 'waitlist-current',
      showId: 'waitlist-show',
      showDate: new Date(2026, 5, 12),
      entryStatus: EntryStatus.WAITLIST,
      paymentStatus: PaymentStatus.PENDING,
      totalFee: 40,
    });
    const acceptedUnpaidPast = makeEntry({
      id: 'accepted-unpaid-past',
      showId: 'accepted-unpaid-past-show',
      showDate: new Date(2026, 4, 1),
      showEndDate: new Date(2026, 4, 2),
      entryStatus: EntryStatus.ACCEPTED,
      paymentStatus: PaymentStatus.PENDING,
      totalFee: 50,
    });

    const { result } = renderFilters({
      entries: [
        acceptedUnpaidCurrent,
        acceptedPaidCurrent,
        pendingReviewCurrent,
        waitlistCurrent,
        acceptedUnpaidPast,
      ],
    });

    expect(result.current.entryStats.currentAcceptedEntries).toBe(2);
    expect(result.current.entryStats.currentPendingEntries).toBe(1);
    expect(result.current.entryStats.currentFees).toBe(65);
    expect(result.current.entryStats.currentAmountDue).toBe(105);
  });

  it('counts scored and move-up-requested entries as accepted (exhibitor "in" family)', () => {
    // Audit F2 follow-up: COMPLETED / MOVE_UP_REQUESTED reach My Entries via the
    // shared mapEntryStatus. They are confirmed entries, so the exhibitor's
    // "accepted" stat must include them rather than dropping them.
    const scored = makeEntry({
      id: 'scored',
      showId: 'scored-show',
      entryStatus: EntryStatus.COMPLETED,
      paymentStatus: PaymentStatus.PAID_ONLINE,
    });
    const moveUp = makeEntry({
      id: 'move-up',
      showId: 'move-up-show',
      entryStatus: EntryStatus.MOVE_UP_REQUESTED,
      paymentStatus: PaymentStatus.PAID_ONLINE,
    });
    const plainAccepted = makeEntry({
      id: 'plain-accepted',
      showId: 'plain-accepted-show',
      entryStatus: EntryStatus.ACCEPTED,
      paymentStatus: PaymentStatus.PAID_ONLINE,
    });

    const { result } = renderFilters({ entries: [scored, moveUp, plainAccepted] });

    expect(result.current.entryStats.accepted).toBe(3);
    expect(result.current.entryStats.pending).toBe(0);
  });

  it('leaves the fee stats on the show-date axis for a scored entry at a future show', () => {
    // A scored entry at a show that has not happened yet can still owe money.
    const scoredUnpaidFuture = makeEntry({
      id: 'scored-unpaid-future',
      showId: 'scored-unpaid-future-show',
      showDate: new Date(2026, 7, 29),
      showEndDate: new Date(2026, 7, 30),
      entryStatus: EntryStatus.COMPLETED,
      entryStatusKind: 'completed',
      paymentStatus: PaymentStatus.PENDING,
      totalFee: 35,
    });

    const { result } = renderFilters({ entries: [scoredUnpaidFuture] });

    expect(result.current.entryStats.currentFees).toBe(35);
    expect(result.current.entryStats.currentAmountDue).toBe(35);
    expect(result.current.entryStats.completedShows).toBe(1);
    expect(result.current.entryStats.upcomingShows).toBe(0);
  });
});

describe('useMyEntriesFilters list', () => {
  it('lists every entry, still-ahead shows first, soonest first', () => {
    const later = makeEntry({ id: 'later', showId: 'later-show', showDate: new Date(2026, 5, 20) });
    const { result } = renderFilters({ entries: [endedShow, later, runningTodayShow] });
    expect(result.current.filteredEntries.map(e => e.id)).toEqual(['running', 'later', 'ended']);
  });

  it('ignores an old ?tab= or ?status= link: My Shows has no filters (MYK9-3433)', () => {
    const { result } = renderFilters(
      { entries: [runningTodayShow, endedShow] },
      '/exhibitor/entries?tab=completed&status=pending'
    );
    expect(result.current.filteredEntries.map(e => e.id)).toEqual(['running', 'ended']);
  });
});

describe('useMyEntriesFilters inbound receipt scope', () => {
  const scopedClass: EntryClass = {
    id: 'e-running',
    name: 'Novice A',
    number: '1',
    fee: 30,
    status: 'entered',
    entryStatusKind: 'accepted',
  };
  const scopedEntry = makeEntry({
    ...runningTodayShow,
    classes: [scopedClass],
  });
  const otherEntry = makeEntry({
    ...endedShow,
    classes: [{ ...scopedClass, id: 'e-ended' }],
  });
  const both = [scopedEntry, otherEntry];

  it('narrows the list to the entries a receipt link named', () => {
    const { result } = renderFilters(
      { entries: both },
      '/exhibitor/entries?showId=running-show&entryIds=e-running'
    );

    expect(result.current.scopeMatch.kind).toBe('entries');
    expect(result.current.filteredEntries.map(e => e.id)).toEqual(['running']);
  });

  it('leaves the page-level stat row unscoped so money still matches My Payments', () => {
    const { result } = renderFilters(
      { entries: both },
      '/exhibitor/entries?showId=running-show&entryIds=e-running'
    );

    expect(result.current.entryStats.total).toBe(2);
  });

  it('clears the scope back to the full list', () => {
    const { result } = renderFilters(
      { entries: both },
      '/exhibitor/entries?showId=running-show&entryIds=e-running'
    );
    expect(result.current.filteredEntries).toHaveLength(1);

    act(() => result.current.clearScope());

    expect(result.current.scopeMatch.kind).toBe('none');
    expect(result.current.filteredEntries).toHaveLength(2);
  });

  it('shows every entry, flagged unmatched, when the link has gone stale', () => {
    const { result } = renderFilters(
      { entries: both },
      '/exhibitor/entries?showId=gone&entryIds=gone'
    );

    expect(result.current.scopeMatch.kind).toBe('unmatched');
    expect(result.current.filteredEntries).toHaveLength(2);
  });

  it('is inert on an ordinary unscoped visit', () => {
    const { result } = renderFilters({ entries: both });

    expect(result.current.scopeMatch.kind).toBe('none');
    expect(result.current.filteredEntries).toHaveLength(2);
  });
});

/**
 * Wait-list positions live in `waitlist_entries`, a table the entries list
 * cannot see (MYK9-417). The rule is pinned in waitlistSurface.test.ts; these
 * cover which inputs the hook hands it.
 */
describe('useMyEntriesFilters wait-list positions', () => {
  const oneEntry = [makeEntry({ id: 'submitted', showId: 's1', showDate: new Date(2026, 5, 20) })];

  it('shows a held position and holds back the empty state', () => {
    const { result } = renderFilters({ entries: [], displayedWaitlistPositionCount: 1 });
    expect(result.current.waitlistSurface.showPositions).toBe(true);
    expect(result.current.waitlistSurface.allowEmptyState).toBe(false);
  });

  it('shows nothing extra with no positions', () => {
    const { result } = renderFilters({ entries: oneEntry });
    expect(result.current.waitlistSurface.showPositions).toBe(false);
    expect(result.current.waitlistSurface.allowEmptyState).toBe(true);
  });

  it('leaves positions out of a receipt-scoped list', () => {
    const { result } = renderFilters(
      { entries: oneEntry, displayedWaitlistPositionCount: 1 },
      '/exhibitor/entries?showId=s1&entryIds=submitted'
    );
    expect(result.current.scopeMatch.kind).not.toBe('none');
    expect(result.current.waitlistSurface.showPositions).toBe(false);
    expect(result.current.waitlistSurface.hasPositions).toBe(true);
  });

  it('still shows positions when the scope link matched nothing', () => {
    // 'unmatched' shows the full list, so it is not a narrowing.
    const { result } = renderFilters(
      { entries: oneEntry, displayedWaitlistPositionCount: 1 },
      '/exhibitor/entries?showId=gone&entryIds=gone'
    );
    expect(result.current.scopeMatch.kind).toBe('unmatched');
    expect(result.current.waitlistSurface.showPositions).toBe(true);
  });
});
