import {
  ACCOUNTED_RESULT_STATUSES,
  EXCLUDED_ENTRY_STATUSES,
  NON_RUNNING_ENTRY_STATUSES,
  notRunningStateOf,
} from '../../../../../supabase/functions/_shared/runOrder';
import { isPendingEntryStatus } from './entryPendingStatus';

/**
 * Canonical answer to "is this entry expected to be scored, and has it been?"
 *
 * These are the decisions recorded in migration
 * `20260712180000_class_status_auto_derivation.sql` (D1/D2), which the server
 * uses to auto-derive class completion:
 *
 *   expected  = entry_status NOT IN ('scratched','withdrawn','moved',
 *                                   'not_accepted','absent')
 *               AND check_in_status IS DISTINCT FROM 'pulled'
 *   accounted = is_scored = true OR result_status IN ('absent','excused','disqualified')
 *   complete  = expected > 0 AND accounted = expected
 *
 * Any surface that reports outstanding scoring work must use these, not its own
 * variant. A second, subtly different rule is how a page ends up disagreeing
 * with the server about whether a class is finished — the readiness block on
 * `/shows/:showId/results` did exactly that (MYK9-118).
 *
 * The parameter type is structural so both the replicated row shape and the
 * class store's `SyncableEntryData` satisfy it without conversion.
 */

/**
 * Lifecycle states meaning the entry is not expected to run.
 *
 * `moved` and `not_accepted` are as terminal as the other three, and leaving
 * them out was MYK9-330: a move-up leaves the SOURCE row live in the original
 * class (`showMapActionMutations` creates the destination entry and marks the
 * original `moved` — deliberately not soft-deleted, so the exhibitor can still
 * see where the run came from), so it sat in the expected set forever, was
 * never scored, and the class could never reach `accounted === expected`.
 *
 * `absent` is also terminal when it appears in `entry_status`; the server
 * rollup now excludes it from the expected denominator (MYK9-356).
 *
 * `cancelled` was dropped in the same change: `entries_entry_status_check` has
 * never permitted it, so it only made this list look longer than the rule.
 */
// The status sets live in the one run-order file (MYK9-2630); they are re-exported here so the
// app's callers keep one import.
export {
  EXCLUDED_ENTRY_STATUSES,
  NON_RUNNING_ENTRY_STATUSES,
  SETTLED_ELSEWHERE_ENTRY_STATUSES,
} from '../../../../../supabase/functions/_shared/runOrder';

/** Fields the rules read, in either casing the mappers emit. */
export interface EntryAccountingFields {
  deletedAt?: string | null | undefined;
  deleted_at?: string | null | undefined;
  entryStatus?: string | undefined;
  entry_status?: string | undefined;
  status?: string | undefined;
  checkInStatus?: string | undefined;
  check_in_status?: string | undefined;
  isScored?: boolean | undefined;
  is_scored?: boolean | undefined;
  resultStatus?: string | undefined;
  result_status?: string | undefined;
}

function normalized(value: string | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

/** True when the entry lifecycle says the dog will not run. */
export function isNonRunningEntry(entry: EntryAccountingFields): boolean {
  const entryStatus = normalized(entry.entryStatus ?? entry.entry_status ?? entry.status);
  return NON_RUNNING_ENTRY_STATUSES.has(entryStatus);
}

/** True when the entry is one the show still expects to put in the ring. */
export function isExpectedEntry(entry: EntryAccountingFields): boolean {
  if (entry.deletedAt != null || entry.deleted_at != null) return false;

  const checkInStatus = normalized(entry.checkInStatus ?? entry.check_in_status);
  const entryStatus = normalized(entry.entryStatus ?? entry.entry_status ?? entry.status);
  return !EXCLUDED_ENTRY_STATUSES.has(entryStatus) && checkInStatus !== 'pulled';
}

/**
 * True when the entry was pulled (check-in `pulled`) or scratched, so any
 * result it carries was recorded BEFORE the pull and is not shown to the
 * exhibitor (MYK9-1258). One predicate for every exhibitor result surface.
 * Deliberately a display rule: scoring accounting still uses `isAccountedFor`.
 */
export function isPulledEntry(entry: EntryAccountingFields): boolean {
  const checkInStatus = normalized(entry.checkInStatus ?? entry.check_in_status);
  const entryStatus = normalized(entry.entryStatus ?? entry.entry_status ?? entry.status);
  return checkInStatus === 'pulled' || entryStatus === 'scratched';
}

/** True when the entry no longer represents outstanding scoring work. */
export function isAccountedFor(entry: EntryAccountingFields): boolean {
  const resultStatus = normalized(entry.resultStatus ?? entry.result_status);
  return (
    entry.isScored === true ||
    entry.is_scored === true ||
    ACCOUNTED_RESULT_STATUSES.has(resultStatus)
  );
}

/**
 * THE membership predicate: is this dog still going to appear in the ring?
 *
 * Every queue-membership question answers to this one function (MYK9-645 round
 * 5). Three rounds of this issue each fixed one branch and left a sibling:
 * `moved` stayed in the run order after the counts excluded it, then an
 * unscored `absent`-RESULT row stayed in the order after being counted as
 * accounted, then a withdrawn row carrying a stale `check_in_status: 'in-ring'`
 * was announced as the dog in the ring while listed under Not running. A
 * predicate with three call sites and three spellings will keep producing those
 * (LESSONS `discriminator-branches`).
 *
 * The `check_in_status !== 'pulled'` clause is redundant with `isExpectedEntry`
 * and kept deliberately: it states the show-day axis explicitly so a future
 * reader does not re-add it somewhere else.
 */
export function isRunnableEntry(entry: EntryAccountingFields): boolean {
  const checkInStatus = normalized(entry.checkInStatus ?? entry.check_in_status);
  return isExpectedEntry(entry) && !isAccountedFor(entry) && checkInStatus !== 'pulled';
}

/**
 * Is this dog in the running line (waiting, or in the ring)? `isRunnableEntry`, less a dog whose
 * recorded result says Withdrawn: the sheets and Show Desk word it Withdrawn (R1-a, MYK9-2630), so
 * no queue may still give it a place or announce it. Accounting and the badge counts keep
 * `isRunnableEntry`, where an unscored withdrawn result is still outstanding work, as on the
 * server. Pending is the caller's `awaitingApproval`, as before.
 */
export function isInRunningLine(entry: EntryAccountingFields): boolean {
  if (!isRunnableEntry(entry)) return false;
  const state = notRunningStateOf({
    entryStatus: entry.entryStatus ?? entry.entry_status ?? entry.status,
    checkInStatus: entry.checkInStatus ?? entry.check_in_status,
    resultStatus: entry.resultStatus ?? entry.result_status,
  });
  return state === null || state === 'pending';
}

/**
 * True when the entry is not yet approved: Pending (MYK9-2376). The ONE Pending predicate the
 * running line answers to (MYK9-2391): the run-queue builders pass it as `awaitingApproval`, so
 * Ringside's queue and Show Desk leave the dog out of the line, and the server's
 * `entry_queue_places_for_classes` does the same. It is deliberately NOT part of
 * `isRunnableEntry`: accounting and the badge counts (`classifyEntries`) still count a Pending dog
 * as expected, and it stays in its Pending tab with its run number.
 *
 * A missing (SQL NULL) entry status is not pending and stays runnable.
 */
export function isAwaitingApproval(entry: EntryAccountingFields): boolean {
  const entryStatus = normalized(entry.entryStatus ?? entry.entry_status ?? entry.status);
  return entryStatus !== '' && isPendingEntryStatus(entryStatus);
}

/**
 * Does this entry belong on a class's run list or paper scoring list?
 *
 * Lifecycle only: withdrawn, scratched, absent, moved, not-accepted and
 * soft-deleted entries are off the list (MYK9-976). The check-in axis is
 * deliberately ignored, so a dog pulled on the day still appears (shown as
 * scratched) while the counts, which use `isExpectedEntry`, leave it out.
 * A pending (not yet accepted) entry stays listed: this predicate never
 * looked at acceptance, and MYK9-976 leaves that call to the owner.
 */
export function isOnClassRunList(entry: EntryAccountingFields): boolean {
  return isExpectedEntry({
    deletedAt: entry.deletedAt,
    deleted_at: entry.deleted_at,
    entryStatus: entry.entryStatus,
    entry_status: entry.entry_status,
    status: entry.status,
  });
}

/** Entries the show expects to run, in input order. */
export function expectedEntries<T extends EntryAccountingFields>(entries: T[]): T[] {
  return entries.filter(isExpectedEntry);
}

/** Expected entries that still need a result. */
export function outstandingEntries<T extends EntryAccountingFields>(entries: T[]): T[] {
  return expectedEntries(entries).filter(entry => !isAccountedFor(entry));
}

/** The expected / accounted pair every "n of m scored" counter must report. */
export interface EntryAccountingCounts {
  /** Entries the show still expects to put in the ring (the denominator). */
  expected: number;
  /** Expected entries that no longer represent outstanding scoring work. */
  accounted: number;
  /** The server's `complete` predicate: `expected > 0 && accounted === expected`. */
  isComplete: boolean;
}

/**
 * Count a class's entries the way the server's auto-derivation does.
 *
 * One call site per counter, so a surface can never grow its own variant: a
 * withdrawn or pulled entry left in the denominator is how the Ringside class
 * list came to render a finished 66-entry class as `64 / 66` (MYK9-645) while
 * the server had it complete.
 */
export function countEntryAccounting(entries: EntryAccountingFields[]): EntryAccountingCounts {
  const expected = expectedEntries(entries);
  const accounted = expected.filter(isAccountedFor).length;
  return {
    expected: expected.length,
    accounted,
    isComplete: expected.length > 0 && accounted === expected.length,
  };
}

/**
 * Which of the entry list's three groups a row belongs to.
 *
 * `not_running` is NOT a hidden state: the judge and the gate steward still
 * need to see that a dog was withdrawn or pulled — they just must not be in
 * either badge's arithmetic (MYK9-645).
 */
export type EntryAccountingGroup = 'pending' | 'completed' | 'not_running';

/**
 * The group one entry belongs to, from the same predicates as the counts and
 * the run queue. By construction:
 *   `pending`     === `isRunnableEntry`
 *   `completed`   === expected AND `isAccountedFor`
 *   `not_running` === NOT `isExpectedEntry`
 * `entryAccountingGrid.test.ts` asserts that equivalence over every
 * status x result_status x check_in_status combination rather than trusting it.
 */
export function classifyEntry(entry: EntryAccountingFields): EntryAccountingGroup {
  if (!isExpectedEntry(entry)) return 'not_running';
  return isRunnableEntry(entry) ? 'pending' : 'completed';
}

/**
 * Classify a class's entries by id, so a surface that cannot import this rule
 * (the shared ringside package) can still group its ROWS by exactly the rule
 * its badges count with. A badge that describes a different set than the list
 * beneath it is the bug this prevents: "Pending 65" over 66 rows.
 */
export function classifyEntries(
  entries: (EntryAccountingFields & { id: string })[]
): Record<string, EntryAccountingGroup> {
  const byId: Record<string, EntryAccountingGroup> = {};
  for (const entry of entries) byId[entry.id] = classifyEntry(entry);
  return byId;
}
