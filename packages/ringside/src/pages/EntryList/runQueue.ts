/**
 * runQueue — the single source of truth for "who is in the ring, who runs next,
 * and in what order" within one class.
 *
 * INTENT (user decision 2026-06-11, inherited from dogsAheadInList): the in-ring
 * dog is NOT part of the waiting queue. `pendingByRunOrder` therefore excludes
 * it, which is why "You're next" shows while a dog is still running — that is
 * how exhibitors think about the queue ("I'm next after this one"). The
 * app-side helpers that once counted *from* the in-ring dog
 * (utils/conflictDetection.ts, hooks/useNotificationMonitor.ts) now normalize
 * through utils/showEntryRunQueue.ts onto this rule, so a push notification can
 * never state a different number than the screen.
 *
 * Typed structurally rather than on ringside's `Entry` so at-show callers can
 * pass replicated rows (which carry breed/call name the scoresheet chips need)
 * and get their own row type back — see `toRunQueueEntry` app-side for the
 * ReplicatedEntry normalizer.
 */

import { checkInStateLabel } from '@myk9/ui/check-in-words';
import { ordinal } from './ordinal';
import {
  armbandOrderKey,
  compareRunOrder,
  notRunningStateOf,
  PULLED_STATUSES,
  WAITING_STATUSES,
} from '../../../../../supabase/functions/_shared/runOrder';

/**
 * Numeric key for ORDERING by armband alone (an armband column sort): an entry
 * with no armband sorts ahead of numbered ones. Run order is `compareByRunOrder`,
 * which puts such a dog last. Never a display value or an identity -- render with
 * `formatArmband`, and compare entries by `id`. (Lives here, not in
 * utils/armband, because this module must stay free of runtime imports.)
 */
export function armbandSortKey(armband: number | string | null | undefined): number {
  // The leading digits, so an issued `12A` sorts beside 12 rather than as NaN (MYK9-2800).
  return armbandOrderKey(armband) ?? 0;
}

/**
 * The minimum an entry must expose to be placed in a class run queue.
 *
 * Optionals are explicitly `| undefined` so hosts compiled with
 * `exactOptionalPropertyTypes` (myK9Show is) can assign a normalized object
 * literal without widening every field at the call site.
 */
export interface RunQueueEntry {
  id: string;
  armband: number | null;
  /**
   * The armband as issued (`12A`), when the host has it. The comparator orders by it, so a
   * suffixed armband sorts beside its number and after it, as on paper and the TV board; the
   * numeric `armband` alone would read `12A` as 12 or NaN (MYK9-2630).
   */
  armbandLabel?: string | null | undefined;
  exhibitorOrder?: number | null | undefined;
  isScored?: boolean | undefined;
  status?: string | undefined;
  /** @deprecated Use status === 'in-ring'; the data adapter still sets this. */
  inRing?: boolean | undefined;
  /**
   * The registration lifecycle says the entry is not yet approved (Pending, MYK9-2391). The host
   * adapter sets it from its one Pending predicate (`isAwaitingApproval`, app-side); this module
   * only honors it: a Pending dog is neither in the ring nor in the waiting line, whatever its
   * check-in status says. It keeps its run number and its accounting row.
   */
  awaitingApproval?: boolean | undefined;
  /**
   * The shared run-order row's verdict (`toRunOrderRow`, MYK9-2630): in the running line, waiting
   * or in the ring. When a host sets it, the queue reads it and `inRing` instead of re-reading the
   * `status` word, which is then for display only. Hosts that leave it unset keep the word rule.
   */
  inLine?: boolean | undefined;
}

export function isInRingEntry(entry: RunQueueEntry): boolean {
  if (entry.awaitingApproval) return false;
  if (entry.inLine !== undefined) return entry.inLine && entry.inRing === true;
  return entry.inRing === true || entry.status === 'in-ring';
}

/** Entries still due to run: unscored with a status that means "still to run" (or none yet). */
export function isInQueue(entry: RunQueueEntry): boolean {
  if (entry.isScored || entry.awaitingApproval) return false;
  if (entry.inLine !== undefined) return entry.inLine;
  return entry.status == null || WAITING_STATUSES.has(entry.status);
}

/**
 * Run-order comparator: the shared `compareRunOrder` (run order, armband fallback, then armband,
 * label and id as tie-breaks; MYK9-995, MYK9-2630). A dog with neither run order nor armband
 * sorts last. The server's place in line (`get_my_entry_queue_places`) is brought into line with
 * it in MYK9-2631.
 */
export function compareByRunOrder(a: RunQueueEntry, b: RunQueueEntry): number {
  return compareRunOrder(
    { id: a.id, runOrder: a.exhibitorOrder, armband: a.armbandLabel ?? a.armband },
    { id: b.id, runOrder: b.exhibitorOrder, armband: b.armbandLabel ?? b.armband }
  );
}

/** The dog currently in the ring, or null. First match wins. */
export function findInRingEntry<T extends RunQueueEntry>(entries: readonly T[]): T | null {
  return entries.find(isInRingEntry) ?? null;
}

/**
 * Every entry still waiting to run, in run order — in-ring, scored, and pulled
 * dogs excluded. Does not mutate the input array.
 */
export function pendingByRunOrder<T extends RunQueueEntry>(entries: readonly T[]): T[] {
  return entries.filter(entry => isInQueue(entry) && !isInRingEntry(entry)).sort(compareByRunOrder);
}

/**
 * The next `limit` dogs due to run, in run order. Returns fewer (or none) when
 * the class is nearly done. `limit` <= 0 yields an empty array.
 */
export function nextPendingCandidates<T extends RunQueueEntry>(
  entries: readonly T[],
  limit: number
): T[] {
  if (limit <= 0) return [];
  return pendingByRunOrder(entries).slice(0, limit);
}

/**
 * Where one entry stands in its class, for display (MYK9-992).
 *
 * The stored `run_order` is internal -- a sort key that starts above 1 and has
 * gaps once dogs finish or a class is re-placed -- so no surface may render it.
 * What a person wants is the place in line, which is derived here from the one
 * queue rule above and never stored. `pulled` wins over `done` (a dog scratched
 * after a score stays scratched), and the in-ring dog is outside the waiting
 * queue (INTENT above), so it reports its state, not a place.
 */
export type RunQueueState =
  | { kind: 'waiting'; place: number }
  /**
   * Waiting, but the rows available cannot say where in line. An exhibitor's
   * own rows are the whole picture only for their own dogs, so counting the
   * dogs ahead from them would promise "Next up" with strangers in front.
   * `runQueueStateOf` never returns this; callers holding a partial queue do.
   */
  | { kind: 'waiting-unknown' }
  /**
   * MYK9-1970: a class scored on paper. The place is a position in the running
   * order, never a countdown; absent when the count is unavailable (offline).
   */
  | { kind: 'paper'; place?: number | undefined }
  /** MYK9-1970: a phone-scored class gone quiet, so a place would be a stale claim. */
  | { kind: 'stale' }
  | { kind: 'in-ring' }
  | { kind: 'done' }
  /** Pulled and withdrawn are different acts (INTENT: Withdraw vs Pull). */
  | { kind: 'pulled' }
  | { kind: 'withdrawn' }
  /** Marked absent, or moved to another class: neither is a pull (MYK9-1940). */
  | { kind: 'absent' }
  /** `toClass` is the class the dog went to, where the screen knows it (MYK9-1940). */
  | { kind: 'moved'; toClass?: string | undefined };

/** The reasons a dog is not running; each reads its own word on every screen. */
export type NotRunningReason = 'pulled' | 'withdrawn' | 'absent' | 'moved';

/** The state an entry holds whatever its place: everything but a waiting dog's number. */
function stateBeforePlace(target: RunQueueEntry): RunQueueState | { kind: 'in-queue' } | null {
  // Terminal states first, by the status the dog is actually in; whatever is
  // left over and still `isInQueue` is a dog that is waiting or in the ring.
  if (target.status === 'withdrawn') return { kind: 'withdrawn' };
  if (target.status === 'absent') return { kind: 'absent' };
  if (target.status === 'moved') return { kind: 'moved' };
  if (target.status != null && PULLED_STATUSES.has(target.status)) return { kind: 'pulled' };
  if (target.isScored || target.status === 'completed') return { kind: 'done' };
  if (!isInQueue(target)) return null; // declined, or a status nobody has decided on
  if (isInRingEntry(target)) return { kind: 'in-ring' };
  return { kind: 'in-queue' };
}

/**
 * Every waiting entry's 1-based place in one sort, for a screen that shows a whole class
 * (MYK9-3678: asking `placeInLine` per row re-sorted the class once for every dog in it).
 * An id missing from the map has no place, exactly as `placeInLine` answers null.
 */
export function placesInLine(entries: readonly RunQueueEntry[]): Map<string, number> {
  const places = new Map<string, number>();
  pendingByRunOrder(entries).forEach((entry, index) => {
    if (stateBeforePlace(entry)?.kind === 'in-queue') places.set(entry.id, index + 1);
  });
  return places;
}

/**
 * The entry's state in `entries` (one class's rows), or null when the entry is
 * not among them. `place` is 1-based over `pendingByRunOrder`.
 */
export function runQueueStateOf(
  entries: readonly RunQueueEntry[],
  entryId: string
): RunQueueState | null {
  const target = entries.find(entry => entry.id === entryId);
  if (!target) return null;
  const state = stateBeforePlace(target);
  if (state?.kind !== 'in-queue') return state;
  const index = pendingByRunOrder(entries).findIndex(entry => entry.id === entryId);
  return index === -1 ? null : { kind: 'waiting', place: index + 1 };
}

/** 1-based place in line, or null for a dog that is finished, in the ring, pulled or unknown. */
export function placeInLine(entries: readonly RunQueueEntry[], entryId: string): number | null {
  const state = runQueueStateOf(entries, entryId);
  return state?.kind === 'waiting' ? state.place : null;
}

/** "Next up", "2nd up", "3rd up", "11th up", "21st up". */
export function formatPlaceInLine(place: number): string {
  if (place <= 1) return 'Next up';
  return `${ordinal(place)} up`;
}

/**
 * What the server says about a place in line (MYK9-1969): `live` may be shown as a
 * countdown, `paper` is position only, `stale` may be out of date.
 */
export type ClaimState = 'live' | 'paper' | 'stale';

/** Read the server's claim state; anything unrecognised is null, never a guess. */
export function parseClaimState(value: unknown): ClaimState | null {
  return value === 'live' || value === 'paper' || value === 'stale' ? value : null;
}

/**
 * The state a counted place takes under the server's claim state (MYK9-1970): live is a count,
 * paper is a position only, stale says the order may be out of date. An absent or unknown claim
 * is read as stale, never as a live count.
 */
export function stateForClaim(place: number, claim: ClaimState | null | undefined): RunQueueState {
  if (claim === 'live') return { kind: 'waiting', place };
  if (claim === 'paper') return { kind: 'paper', place };
  return { kind: 'stale' };
}

/**
 * The one rule for a claim state when it is not certain (MYK9-1970). The server's answer wins.
 * With none (offline, loading, a failed read, a dog the account does not own): paper when the
 * class is flagged paper, or follows the show (`classOnPaper` null) and the show's device-scoring
 * switch is off, which is the server's own rule. Otherwise `unknown`, which is stale unless the
 * caller says what unknown means: nothing is a live count without an explicit `live`.
 */
export function resolveClaim(input: {
  server?: ClaimState | null | undefined;
  classOnPaper?: boolean | null | undefined;
  showUsesDeviceScoring?: boolean | null | undefined;
  unknown?: ClaimState | undefined;
}): ClaimState {
  if (input.server) return input.server;
  if (input.classOnPaper === true) return 'paper';
  if (input.classOnPaper == null && input.showUsesDeviceScoring === false) return 'paper';
  return input.unknown ?? 'stale';
}

/** The second line a paper class shows beside its position (MYK9-1970). */
export const PAPER_CLASS_NOTE =
  'This class is scored on paper. Listen for your number at the ring.';

/** The note that goes with a state, or null when it carries none. */
export function runQueueStateNote(state: RunQueueState | null | undefined): string | null {
  return state?.kind === 'paper' ? PAPER_CLASS_NOTE : null;
}

/** The label for any state: a place for a waiting dog, otherwise the state itself. */
export function formatRunQueueState(state: RunQueueState): string {
  switch (state.kind) {
    case 'waiting':
      return formatPlaceInLine(state.place);
    case 'waiting-unknown':
      return 'Waiting';
    case 'paper':
      return state.place && state.place >= 1
        ? `${ordinal(state.place)} in the running order`
        : 'In the running order';
    case 'stale':
      return 'Order may be out of date';
    case 'in-ring':
      return checkInStateLabel('in-ring');
    case 'done':
      return 'Done';
    case 'pulled':
      // Not on the shared check-in table: the queue cannot tell a day-of pull from a scratch
      // before the show, so "at the show" could be false (MYK9-632).
      return 'Pulled';
    case 'withdrawn':
      return 'Withdrawn';
    case 'absent':
      return 'Absent';
    case 'moved':
      return state.toClass ? `Moved to ${state.toClass}` : 'Moved';
  }
}

/**
 * Why a dog is not running, from its lifecycle status and its check-in status. The lifecycle
 * status (withdrawn, absent, moved, scratched) wins over a check-in `pulled`: it is the later,
 * more definite fact. The one precedence the judge's list, the exhibitor's rows and the staff
 * dog page share (MYK9-1940). Undefined means the dog is running.
 */
export function notRunningReasonOf(
  lifecycleStatus: string | null | undefined,
  checkInStatus: string | null | undefined
): NotRunningReason | undefined {
  const state = notRunningStateOf({ entryStatus: lifecycleStatus, checkInStatus });
  if (state === 'withdrawn' || state === 'absent') return state;
  if (lifecycleStatus === 'moved') return 'moved';
  return state === 'pulled' ? 'pulled' : undefined;
}

/** The word for a dog that is not running; the judge's list and the exhibitor's rows share it. */
export function notRunningLabel(reason: NotRunningReason, toClass?: string): string {
  return formatRunQueueState(reason === 'moved' ? { kind: reason, toClass } : { kind: reason });
}

// Dependency-free, so the app's time formatter can parse class times without
// importing the ringside UI barrel into the entry chunk (MYK9-844, MYK9-1526).
export {
  parseClassTime,
  pickClassTime,
  type ParsedClassTime,
} from '../ClassList/utils/classTimeValue';
export {
  mergeSectionCancellation,
  mergeSectionPhase,
  mergeSectionStatus,
  type CancellationSource,
  type MergedSectionCancellation,
  type MergedSectionPhase,
  type PhaseSource,
} from '../ClassList/utils/combinedSectionState';

export { buildCombinedClassName } from '../ClassList/utils/combinedClassName';
