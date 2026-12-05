import { useState, useMemo, useCallback } from 'react';
import type { Entry } from '../../../stores/entryStore';
import { gateRank } from '../gateRank';
import { issuedArmband } from '../../../utils/armband';
import { armbandSortKey, compareByRunOrder, isInRingEntry } from '../runQueue';

/**
 * Filter/sort/search hook for both entry-list modes (single class, combined A/B).
 *
 * Pure client-side reducer over an in-memory entries array — no data
 * fetching, no app services. Moved into @myk9/ringside in PR E2a; the host
 * app re-exports it via apps/myk9q/src/pages/EntryList/hooks/useEntryListFilters.ts
 * as a shim so existing callers stay green.
 */

export type TabType = 'pending' | 'completed';

/**
 * The three groups an entry row can fall into. `not_running` has no tab of its
 * own: it renders under a labelled divider at the bottom of the Pending tab
 * and is excluded from both badges (MYK9-645).
 */
export type EntryGroup = TabType | 'not_running';
/**
 * `'section-armband'` groups a combined Novice A/B list by section before
 * armband. It is meaningless on a single-class list, which has one section --
 * it is in the union because both modes share one page (MYK9-260), and it
 * degrades to plain armband order when no entry carries a section.
 */
export type SortType = 'armband' | 'run' | 'placement' | 'section-armband';
export type SectionFilter = 'all' | 'A' | 'B';

// =============================================================================
// SORT COMPARATORS
// =============================================================================

type SortComparator = (a: Entry, b: Entry) => number;

/** Orders by the armband as issued, so `12A` sits beside 12 (MYK9-2800). */
const byArmband: SortComparator = (a, b) =>
  armbandSortKey(issuedArmband(a)) - armbandSortKey(issuedArmband(b));

/**
 * Sort comparators for each sort type.
 * Extracted for cleaner code and easier testing.
 */
const sortComparators: Record<SortType, SortComparator> = {
  'section-armband': (a, b) => {
    if (a.section && b.section && a.section !== b.section) {
      return a.section.localeCompare(b.section);
    }
    return byArmband(a, b);
  },

  // The shared run-order rule (exhibitorOrder, armband fallback, then armband and id as
  // tie-breaks), so this list agrees with Up next and dogs-ahead (MYK9-1808).
  run: compareByRunOrder,

  placement: (a, b) => {
    // Section FIRST. A combined Novice A/B list is two competitions that ran
    // together, and A/B exists precisely so each section is PLACED separately
    // -- so there are two 1sts, two 2nds, and so on. Ordering by number alone
    // interleaves them and presents the pair as one ranking that nobody
    // actually competed in. Single-class lists carry one section (or none), so
    // this falls through to the placement compare unchanged.
    if (a.section && b.section && a.section !== b.section) {
      return a.section.localeCompare(b.section);
    }
    // Entries without a placement go last.
    const aPlacement = a.placement || 999;
    const bPlacement = b.placement || 999;
    if (aPlacement !== bPlacement) {
      return aPlacement - bPlacement;
    }
    // Tie-breaker: armband
    return byArmband(a, b);
  },

  armband: (a, b) => byArmband(a, b),
};

/**
 * Apply priority sorting (in-ring first, pulled last, gate dogs bubbled).
 * Returns 0 if no priority difference, otherwise -1/1.
 *
 * The gate bubble (MYK9-83) is opportunistic: every entry ranks the same when
 * no dog carries `at-gate` / `come-to-gate`, so a class with no check-in data —
 * the common paper-gate case — sorts exactly as it did before.
 */
function getPriorityDiff(
  a: Entry,
  b: Entry,
  prioritizeInRing: boolean,
  deprioritizePulled: boolean,
  prioritizeAtGate: boolean
): number {
  // In-ring dogs ALWAYS come first (if enabled)
  if (prioritizeInRing) {
    const aIsInRing = isInRingEntry(a);
    const bIsInRing = isInRingEntry(b);
    if (aIsInRing && !bIsInRing) return -1;
    if (!aIsInRing && bIsInRing) return 1;
  }

  // Pulled dogs go to the end (if enabled)
  if (deprioritizePulled) {
    const aIsPulled = a.status === 'pulled';
    const bIsPulled = b.status === 'pulled';
    if (aIsPulled && !bIsPulled) return 1;
    if (!aIsPulled && bIsPulled) return -1;
  }

  // Gate dogs bubble above plain pending — but only ever demote a dog relative
  // to one that actually carries a gate status, never reorder statusless dogs.
  if (prioritizeAtGate) {
    const rankDiff = gateRank(a) - gateRank(b);
    if (rankDiff !== 0) return rankDiff < 0 ? -1 : 1;
  }

  return 0; // No priority difference
}

export interface EntryListFiltersSnapshot {
  activeTab: TabType;
  sortBy: SortType;
  searchTerm: string;
  sectionFilter: SectionFilter;
}

interface UseEntryListFiltersOptions {
  initialFilters?: EntryListFiltersSnapshot | undefined;
  entries: Entry[];
  /** Enable section filter for combined views (default: false) */
  supportSectionFilter?: boolean;
  /** Sort in-ring dogs first (default: false) */
  prioritizeInRing?: boolean;
  /** Sort pulled dogs last (default: false) */
  deprioritizePulled?: boolean;
  /**
   * Bubble dogs flagged `at-gate` / `come-to-gate` above plain pending dogs
   * (default: follows `prioritizeInRing`, i.e. on for the ringside entry list).
   * No-op when no entry carries a gate status.
   */
  prioritizeAtGate?: boolean;
  /**
   * Per-entry group supplied by the host (`ClassInfo.entryClassification`).
   * When present it decides BOTH badges and BOTH lists, so the numbers and the
   * rows can never describe different sets (MYK9-645). Absent, every entry
   * falls back to the `isScored` split and no entry is `not_running`.
   */
  entryClassification?: Record<string, EntryGroup> | undefined;
  /** Default sort type (default: 'armband') */
  defaultSort?: SortType;
}

/**
 * Shared hook for filtering, sorting, and searching entries.
 * Supports both single class and combined class views.
 *
 * **Sorting Features:**
 * - **armband**: Sort by armband number
 * - **name**: Sort by call name alphabetically
 * - **handler**: Sort by handler name alphabetically
 * - **breed**: Sort by breed alphabetically
 * - **run**: Sort by exhibitor order (run order)
 * - **placement**: Sort by placement (scored entries only)
 *
 * **Priority Sorting:**
 * - **prioritizeInRing**: In-ring dogs always appear first
 * - **deprioritizePulled**: Pulled dogs always appear last
 *
 * @example
 * ```tsx
 * // Combined A/B usage
 * const { filteredEntries, searchTerm, setSearchTerm } = useEntryListFilters({
 *   entries: localEntries,
 *   supportSectionFilter: true
 * });
 *
 * // Full usage (EntryList with drag-and-drop)
 * const { filteredEntries, sortBy, setSortBy } = useEntryListFilters({
 *   entries: localEntries,
 *   prioritizeInRing: true,
 *   deprioritizePulled: true,
 *   defaultSort: 'run'
 * });
 * ```
 */
export const useEntryListFilters = ({
  entries,
  supportSectionFilter = false,
  prioritizeInRing = false,
  deprioritizePulled = false,
  prioritizeAtGate = prioritizeInRing,
  entryClassification,
  defaultSort = 'armband',
  initialFilters,
}: UseEntryListFiltersOptions) => {
  // Filter and sort state
  const [activeTab, setActiveTab] = useState<TabType>(initialFilters?.activeTab ?? 'pending');
  const [sortBy, setSortBy] = useState<SortType>(initialFilters?.sortBy ?? defaultSort);
  const [searchTerm, setSearchTerm] = useState(initialFilters?.searchTerm ?? '');
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>(
    initialFilters?.sectionFilter ?? 'all'
  );

  // ==========================================================================
  // PRE-COMPUTED VALUES
  // ==========================================================================

  // ==========================================================================
  // FILTER FUNCTIONS
  // ==========================================================================

  /**
   * The group one entry belongs to. The host's map wins; without it the legacy
   * `isScored` split is reproduced exactly, and nothing is ever `not_running`.
   */
  const classify = useCallback(
    (entry: Entry): EntryGroup =>
      entryClassification?.[entry.id] ?? (entry.isScored ? 'completed' : 'pending'),
    [entryClassification]
  );

  /** Filter entries by tab (pending/completed) */
  const filterByTab = useCallback(
    (entry: Entry, tab: TabType): boolean => classify(entry) === tab,
    [classify]
  );

  /**
   * Rows the tab SHOWS, which is not the same as rows the tab COUNTS: the
   * Pending tab also carries the `not_running` group, below its own divider.
   */
  const isVisibleOnTab = useCallback(
    (entry: Entry, tab: TabType): boolean =>
      tab === 'completed' ? classify(entry) === 'completed' : classify(entry) !== 'completed',
    [classify]
  );

  /** Filter entries by section (for combined view) */
  const filterBySection = useCallback(
    (entry: Entry, section: SectionFilter): boolean => {
      if (!supportSectionFilter || section === 'all') return true;
      return entry.section === section;
    },
    [supportSectionFilter]
  );

  /** Filter entries by search term */
  const filterBySearch = useCallback((entry: Entry, term: string): boolean => {
    if (!term) return true;
    const searchLower = term.toLowerCase();
    return (
      issuedArmband(entry)?.toLowerCase().includes(searchLower) ||
      entry.callName?.toLowerCase().includes(searchLower) ||
      entry.breed?.toLowerCase().includes(searchLower) ||
      entry.handler?.toLowerCase().includes(searchLower)
    );
  }, []);

  // ==========================================================================
  // SORT FUNCTION (using extracted comparators)
  // ==========================================================================

  /**
   * Sort entries with priority handling and type-specific comparators.
   */
  const sortEntries = useCallback(
    (a: Entry, b: Entry, sortType: SortType): number => {
      // Check priority first (in-ring first, pulled last)
      const priorityDiff = getPriorityDiff(
        a,
        b,
        prioritizeInRing,
        deprioritizePulled,
        prioritizeAtGate
      );
      if (priorityDiff !== 0) return priorityDiff;

      // Apply sort-type specific comparator
      const comparator = sortComparators[sortType];
      return comparator(a, b);
    },
    [prioritizeInRing, deprioritizePulled, prioritizeAtGate]
  );

  // ==========================================================================
  // COMPUTED VALUES
  // ==========================================================================

  /** Filtered and sorted entries */
  const filteredEntries = useMemo(() => {
    const filtered = entries.filter(
      entry =>
        isVisibleOnTab(entry, activeTab) &&
        filterBySection(entry, sectionFilter) &&
        filterBySearch(entry, searchTerm)
    );

    // Sort the filtered entries (create copy to avoid mutating)
    return [...filtered].sort((a, b) => sortEntries(a, b, sortBy));
  }, [
    entries,
    activeTab,
    sectionFilter,
    searchTerm,
    sortBy,
    isVisibleOnTab,
    filterBySection,
    filterBySearch,
    sortEntries,
  ]);

  /**
   * Count entries by tab, within the selected section (so the badges match the
   * rows under them) but ignoring search and the active tab (so the inactive
   * tab still shows its real count while a search narrows the active one).
   */
  const entryCounts = useMemo(() => {
    const inSection = entries.filter(e => filterBySection(e, sectionFilter));
    const pending = inSection.filter(e => filterByTab(e, 'pending')).length;
    const completed = inSection.filter(e => filterByTab(e, 'completed')).length;
    return { pending, completed };
  }, [entries, filterByTab, filterBySection, sectionFilter]);

  /**
   * Pending, completed and not-running entries (filtered by tab, search,
   * section). Grouped by the SAME `classify` the badges count with, so the
   * Pending badge always equals the number of rows above the divider.
   */
  const pendingEntries = useMemo(
    () => filteredEntries.filter(e => classify(e) === 'pending'),
    [filteredEntries, classify]
  );
  const completedEntries = useMemo(
    () => filteredEntries.filter(e => classify(e) === 'completed'),
    [filteredEntries, classify]
  );
  // INTENT: a withdrawn or pulled dog stays VISIBLE to the judge and the gate
  // steward -- "did #114 scratch, or have I just not got to her?" is a question
  // the ring asks out loud. These rows already sorted last via
  // `deprioritizePulled`; they are now a LABELLED group rather than a silent
  // tail, and they are in neither badge. Do not hide them.
  const notRunningEntries = useMemo(
    () => filteredEntries.filter(e => classify(e) === 'not_running'),
    [filteredEntries, classify]
  );

  /**
   * The list drag mode shows and reorders: EVERY pending dog, in run order, whatever the search,
   * Section tab or status tab say. A drop numbers the list it was dragged in 1..N, so a subset
   * would collide with the dogs the filter hides (MYK9-1808). Drag only exists in drag mode, so
   * hosts hand this to the drag hook as its `currentEntries` and the page renders it there.
   */
  const dragEntries = useMemo(
    () => entries.filter(e => classify(e) === 'pending').sort((a, b) => sortEntries(a, b, 'run')),
    [entries, classify, sortEntries]
  );

  /**
   * Count entries by section (for combined view). Running dogs only -- the same
   * rule as the Pending/Completed badges, so a section's count equals its two
   * badges and "All Sections" equals the class card (MYK9-645).
   */
  const sectionCounts = useMemo(() => {
    if (!supportSectionFilter) return null;
    const running = entries.filter(e => classify(e) !== 'not_running');
    return {
      all: running.length,
      A: running.filter(e => e.section === 'A').length,
      B: running.filter(e => e.section === 'B').length,
    };
  }, [entries, supportSectionFilter, classify]);

  /**
   * Reset all filters
   */
  const resetFilters = useCallback(() => {
    setSearchTerm('');
    setSortBy(defaultSort);
    setSectionFilter('all');
  }, [defaultSort]);

  return {
    // State
    activeTab,
    sortBy,
    searchTerm,
    sectionFilter,

    // Setters
    setActiveTab,
    setSortBy,
    setSearchTerm,
    setSectionFilter,

    // Computed
    filteredEntries,
    pendingEntries,
    completedEntries,
    notRunningEntries,
    dragEntries,
    entryCounts,
    sectionCounts,

    // Actions
    resetFilters,

    // Helpers
    supportSectionFilter,
  };
};
