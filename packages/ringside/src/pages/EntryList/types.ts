/**
 * Shared types for the EntryList page in @myk9/ringside.
 *
 * Moved from apps/myk9q/src/pages/EntryList/CombinedEntryList.types.ts in
 * PR E2a — pure helpers + hooks extraction. Host app re-exports this barrel
 * via apps/myk9q/src/pages/EntryList/CombinedEntryList.types.ts as a shim
 * so existing in-app imports stay green.
 *
 * PR E2b extends this with `ClassInfo`, `EntryListData`, and
 * `EntryListDataDependencies` — the return shape and DI surface for the
 * `useEntryListData` hook moved in the same PR. The DI shape follows the
 * direct-arg precedent established by `StatusDependencies` in PR E1d
 * (apps/myk9q never mounted RingsideProvider; every shipped hook injects
 * its deps as a parameter rather than via context).
 */

import type { UserRole } from '../../auth/passcodes';
import type { Entry } from '../../stores/entryStore';

export type SortOrder = 'run' | 'armband' | 'placement' | 'section-armband';

export type PrintDialogType =
  'check-in' | 'results-a' | 'results-b' | 'scoresheet-a' | 'scoresheet-b' | null;

export interface PrintDialogState {
  type: PrintDialogType;
}

export interface ResetConfirmState {
  show: boolean;
  entry: Entry | null;
}

// =============================================================================
// useEntryListData — data shape (PR E2b)
// =============================================================================

/**
 * Class header metadata returned alongside the entries array. The host
 * builds this from its replicated classes/trials tables (or Supabase
 * fallback) — ringside just renders it.
 */
export interface ClassInfo {
  className: string;
  element: string;
  level: string;
  section?: string;
  trialId?: string;
  trialDate?: string;
  /** trials.name — the display label (MYK9-704); trialNumber is only its fallback. */
  trialName?: string;
  trialNumber?: string;
  judgeName?: string;
  judgeNameB?: string;
  actualClassId?: string;
  actualClassIdA?: string;
  actualClassIdB?: string;
  selfCheckin?: boolean;
  /** Registry id ('AKC' | 'UKC' | 'ASCA') for placement ribbon colours (MYK9-1086). */
  registry?: string;
  classStatus?: string;
  /**
   * MYK9-1970: what the host knows about where the class is scored. 'paper' and 'unknown' (the
   * claim rows have not loaded) both withhold the now-and-next layout: a paper class names no
   * next dog, and nothing claims one without the data. Absent means known phone-scored.
   */
  paperClaim?: 'paper' | 'unknown' | undefined;
  /**
   * The class's status in ringside's own eight-value vocabulary (`ClassStatusValue`),
   * for the status dialog's "current" marker. `classStatus` stays the host's stored
   * status, which other consumers read; this is the same state with the ring phase
   * and Expected start folded in (MYK9-1513). Absent: the dialog falls back to `classStatus`.
   */
  ringsideStatus?: string;
  /**
   * The ring phase as the host's class card words it: "Briefing 10:00 AM", "Break Until
   * 10:30 AM", "Start Time 11:00 AM" or "Offline Scoring" (MYK9-1526). Host-formatted so
   * the card and the header share one formatter; absent for any other status, where the
   * header keeps showing `classStatus`.
   */
  statusLabel?: string;
  /** Prefill for the status dialog's time inputs, "HH:MM" (MYK9-1513). */
  briefingTime?: string;
  breakUntilTime?: string;
  expectedStartTime?: string;
  /**
   * The host's canonical expected / accounted pair (`entryAccounting.ts`).
   *
   * REQUIRED, not optional (MYK9-646). `buildClassInfo` already describes them
   * as "required, not optional, so a caller cannot silently fall back to raw
   * `entries.length`" — but while the TYPE said optional, every consumer could
   * write a `?? entries.length` arm and stay green, which is how the class
   * dialogs came to render "66 entries" beside a "Pending 65" badge. A host
   * that cannot compute the pair must now fail to compile.
   */
  totalEntries: number;
  completedEntries: number;
  /**
   * Pending / completed counts computed by the HOST, handed in rather than
   * re-derived from the entries array (MYK9-645).
   *
   * The tab counter and the class-details header were two different rules on
   * one screen: the header reported the host's expected/accounted pair while
   * the tabs counted raw rows, so a class with one withdrawn entry read
   * "0 of 65" beside "Pending 66". `pending` is expected minus accounted and
   * `completed` is accounted, per the host's canonical entry-accounting rule.
   *
   * Optional: other ringside consumers that do not supply it keep the
   * entries-array derivation. The rule itself deliberately stays host-side
   * (MYK9-646 covers the remaining ringside counters).
   */
  statusCounts?: { pending: number; completed: number };
  /**
   * Per-entry group, keyed by entry id, computed by the HOST from the same
   * predicates as `statusCounts` (MYK9-645).
   *
   * A badge must describe the rows beneath it. `statusCounts` alone fixed the
   * numbers and left the LISTS on `!isScored`, so "Pending 65" sat above 66
   * rows and an unscored `result_status: 'absent'` row counted as Completed in
   * the badge while rendering in the Pending list. The package groups its rows
   * by this map instead of re-deriving a rule it cannot see.
   *
   * `not_running` rows (withdrawn, scratched, moved, not_accepted, pulled at
   * check-in) stay VISIBLE under a labelled group at the bottom of the Pending
   * tab and are in neither badge.
   *
   * Optional: consumers that supply nothing keep the `isScored` derivation and
   * get no `not_running` group.
   */
  entryClassification?: Record<string, 'pending' | 'completed' | 'not_running'>;
  timeLimit?: string;
  timeLimit2?: string;
  timeLimit3?: string;
  areas?: number;
  /**
   * The class's scoresheet times each area against its own max (MYK9-1098), so
   * Set Max Time asks for one time per area. Otherwise it asks for one time.
   */
  perAreaMaxTimes?: boolean;
  visibilityPreset?: 'open' | 'standard' | 'review' | 'custom';
  /** Server timestamp that authorizes released-results presentation. */
  resultsReleasedAt?: string | null;
  /** `classes.judge_signed_off_at`: released placements read preliminary until set (MYK9-2709). */
  judgeSignedOffAt?: string | null;
  /** A combined A/B pair: each section's own initials, so each podium is final on its own. */
  sectionJudgeSignedOffAt?: Record<string, string | null>;
  /** Server-authoritative completion; never infer this from raw entry counts. */
  isScoringFinalized?: boolean;
  /** Server class timing, with entry timestamps used only as an offline fallback. */
  actualStartTime?: string;
  actualEndTime?: string;
  /** Class-aggregate scoring rules (one value per class, not per area). */
  hidesKnown?: boolean;
  distractionCount?: number;
}

/** The pair `useEntryListData` returns and React Query caches. */
export interface EntryListData {
  entries: Entry[];
  classInfo: ClassInfo | null;
}

// =============================================================================
// useEntryListData — DI surface (PR E2b)
// =============================================================================

/**
 * Capabilities the host must supply to `useEntryListData`.
 *
 * Empirically scoped — follows the established direct-arg DI pattern
 * (`StatusDependencies` from PR E1d). Each method is what the hook
 * actually CALLS, not the underlying machinery (entryService, supabase,
 * replication manager). The host implements each one however it wants;
 * in apps/myk9q the bindings live in the shim at
 * `src/pages/EntryList/hooks/useEntryListData.ts`.
 *
 * Design note — why not a `RingsideServices` context slot?
 * --------------------------------------------------------
 * `RingsideProvider` was shipped in PR E0.5 but as of PR E2b, apps/myk9q
 * has never mounted it (zero callsites). E1d explicitly bypassed the
 * provider for the same reason — direct-arg DI is the actual codebase
 * pattern. Adding a services slot to a never-mounted context would be
 * the speculative widening that `RingsideContextValue`'s design note
 * warns against (see `context/types.ts`). If a future PR mounts the
 * provider for real, this interface can be re-exposed as the shape of a
 * `services.entryListData` slot — the call sites won't change.
 */
export interface EntryListDataDependencies {
  /**
   * Currently authenticated role + show context, as a value snapshot.
   * Matches `RingsideAuth`'s shape for the fields this hook reads, so a
   * future provider-mount refactor is a straight rewire.
   */
  auth: {
    role: UserRole | null;
    showContext: { licenseKey: string } | null;
  };
  /**
   * Fetch entries + classInfo for a single class. Host strategy (cache
   * first, Supabase fallback, etc.) is opaque to ringside.
   *
   * `userRole` is passed explicitly rather than read off `auth` because
   * the hook applies a `'exhibitor'` default when `auth.role` is `null`;
   * passing the resolved role keeps that defaulting visible at the call
   * site.
   */
  fetchSingleClass: (
    classId: string,
    licenseKey: string,
    userRole: UserRole
  ) => Promise<EntryListData>;
  /**
   * Fetch entries + classInfo for a combined-class (A + B) view. Same
   * contract as `fetchSingleClass` but for two class ids.
   */
  fetchCombinedClasses: (
    classIdA: string,
    classIdB: string,
    licenseKey: string,
    userRole: UserRole
  ) => Promise<EntryListData>;
  /**
   * Force-sync the entries and classes replicated tables. Resolves when
   * sync completes. Rejection is expected when offline — the hook
   * swallows it and falls back to cached data (offline-first contract).
   *
   * Implementation note for hosts: this is exactly the "two
   * `manager.syncTable(...)` calls in `Promise.all`" pattern from
   * apps/myk9q; surfaced as a single method so ringside doesn't reach
   * for a `ReplicationManager` instance directly.
   */
  forceSyncEntriesAndClasses: (licenseKey: string) => Promise<void>;
  /**
   * Subscribe to changes in the entries + classes replicated tables.
   * The host is responsible for filtering out the immediate "initial"
   * callback that some pub-sub implementations fire on subscribe — `cb`
   * should only be invoked on actual data changes after the
   * subscription is established.
   *
   * Returns an unsubscribe function. The hook calls it during effect
   * cleanup. The function may be a sync stub while the host async-loads
   * its replication manager; the hook tolerates a no-op return.
   */
  subscribeToReplicationChanges: (cb: () => void) => () => void;
}
