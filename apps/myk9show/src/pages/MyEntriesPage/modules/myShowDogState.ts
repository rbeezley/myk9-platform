/**
 * Pure derivations for the dog card's rolled-up chip and each class row's state
 * (D4). Nothing here fetches, renders, or writes — the component picks colours
 * and copy from the `kind` it gets back.
 *
 * The two derivations answer different questions on purpose: the chip says what
 * is true of the DOG (entry status, or the strongest day-of signal across its
 * classes), while the row says what is true of ONE class (its result, its
 * check-in state, or the control it can offer right now).
 *
 * @module MyEntriesPage/modules/myShowDogState
 */

import { isAccountedFor, isPulledEntry } from '@/features/_shared/entryAccounting';
import { EntryStatus } from '@/types/show-registration-types';
import type { EntryStatusKind } from '@/services/entryDisplay/entryDisplaySelectors';
import { mapEntryStatusKindToUi } from '@/services/entryDisplay/entryStatusUiAdapter';
import { getEntryStatusStateLabel } from '@/components/entries/management/reviewStateLabels';
import {
  isClassCheckInAvailableToday,
  isClassCheckInEligibleAnyDay,
  isTrialDayPast,
  trialDayState,
  type DayCheckInContext,
} from './dayCheckIn';
import { isOfferToPay, isOpenOfferOnly } from './ownEntryVisibility';
import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import { getEntryStatusBadgeLabel, getStatusBadgeValue } from './myEntriesUtils';
import { getPartiallyScoredState, isSettledWithoutScore } from './myEntriesStats.helpers';
import { checkInStateLabel } from '@myk9/ui';
import { dominantStatus, dominantStatusKind } from './groupEntriesByOrder';
import {
  isExpectedClass,
  isLiveByLifecycle,
  isSettledByOutcome,
  settledLifecycleKind,
  type SettledLifecycleKind,
} from './myShowLifecycle';

/** The shared check-in state words (MYK9-2093) the dog chip names a check-in state with. */
const CHECK_IN_LABEL = {
  pulled: checkInStateLabel('pulled'),
  conflict: checkInStateLabel('conflict'),
  'in-ring': checkInStateLabel('in-ring'),
  'at-gate': checkInStateLabel('at-gate'),
  'checked-in': checkInStateLabel('checked-in'),
};

/* ------------------------------------------------------------------ rows -- */

export type ClassRowKind =
  | 'result'
  | 'in-ring'
  | 'at-gate'
  | 'come-to-gate'
  | 'conflict'
  | 'pulled'
  | 'withdrawn'
  | 'scratched'
  | 'moved'
  | 'not-accepted'
  | 'offer-expired'
  | 'checked-in'
  | 'check-in-available'
  | 'opens-later'
  | 'not-yet-eligible'
  | 'closed-today'
  | 'day-unknown'
  | 'not-run'
  | 'absent';

export interface ClassRowState {
  kind: ClassRowKind;
}

/**
 * The row kind each settled lifecycle renders as. `moved` and `not_accepted`
 * keep their own kinds rather than reading as a withdrawal: a move-up's source
 * row went somewhere, and a decline is the secretary's, not the exhibitor's.
 *
 * WHICH rows are settled is `settledLifecycleKind` (`./myShowLifecycle`), the
 * one predicate the chip and the stats helpers share (MYK9-624). It keys on
 * the lossless `entryStatusKind`, never the UI enum, which folds a terminal
 * `absent` row onto PENDING — the row then fell through to the day math and
 * offered "check in with the secretary" on the trial day (MYK9-582).
 */
const SETTLED_ROW_KINDS: Readonly<Record<SettledLifecycleKind, ClassRowKind>> = {
  withdrawn: 'withdrawn',
  scratched: 'scratched',
  absent: 'absent',
  moved: 'moved',
  not_accepted: 'not-accepted',
  offer_expired: 'offer-expired',
};

/** The row kind for a class the show will never put in the ring, or `undefined`. */
function settledRowKind(cls: MyShowClass): ClassRowKind | undefined {
  const settled = settledLifecycleKind(cls);
  return settled ? SETTLED_ROW_KINDS[settled] : undefined;
}

/**
 * Derive one class row's state.
 *
 * Precedence: a recorded outcome (a result, then a settled absence, then a
 * settled lifecycle) outranks any check-in state, which outranks the controls.
 * With no state and no outcome the row either offers check-in (today, eligible,
 * toggle open), announces the day it opens, or — once its day has passed —
 * reports that it never ran.
 */
export function deriveClassRowState(cls: MyShowClass, ctx: DayCheckInContext): ClassRowState {
  // A pull outranks a result recorded before it (MYK9-1258): a scored entry the
  // secretary then pulled keeps its result columns, and the card header already
  // reads "Pulled" off the same check-in column, so the row must not contradict
  // it with a stale Q. A row settled by lifecycle (withdrawn, stored scratched)
  // keeps its own word: its check-in value is stale (MYK9-582).
  if (cls.isScored === true) {
    const settled = settledRowKind(cls);
    if (settled === 'scratched') return { kind: 'scratched' };
    if (!settled && isPulledEntry(cls)) return { kind: 'pulled' };
    return { kind: 'result' };
  }
  // A RECORDED outcome without a score (absent, excused, or a WD result)
  // outranks the lifecycle on purpose: a row withdrawn on paper but marked
  // absent/excused in the ring has an outcome the exhibitor should see, and
  // `ResultBadge` names it exactly (ABS / EX / WD). The lifecycle branch below
  // only speaks for rows with no outcome at all.
  if (isSettledByOutcome(cls)) return { kind: 'absent' };
  // Settled by lifecycle — before any check-in state can speak for it, and
  // before the day math, which otherwise offered such a row "check in with the
  // secretary" on the trial day and nothing at all before it (MYK9-582). A
  // settled row must never reach the day math, with no exceptions: the
  // cancelled-show carve-out tried in round 2 put every row of a cancelled
  // show, withdrawn ones included, straight back into that copy.
  const settled = settledRowKind(cls);
  if (settled) return { kind: settled };

  // The check-in column is the ONLY source of a check-in state (MYK9-3174).
  // `entryStatusKind` is deliberately not consulted: `getEntryStatusKindForDisplay`
  // collapses checked-in, at-gate AND in-ring into one `in_ring` kind, and it also
  // reads a day-of value left in `entry_status`, which nothing in the app writes
  // and a reset to "Not checked in" never clears. Falling back to it kept a reset
  // class saying "in the ring" with no Check in action while the day button, which
  // reads the column alone, offered it again.
  if (cls.checkInStatus === 'in-ring') return { kind: 'in-ring' };
  if (cls.checkInStatus === 'pulled') return { kind: 'pulled' };
  if (cls.checkInStatus === 'conflict') return { kind: 'conflict' };
  if (cls.checkInStatus === 'at-gate') return { kind: 'at-gate' };
  if (cls.checkInStatus === 'come-to-gate') return { kind: 'come-to-gate' };
  if (cls.checkInStatus === 'checked-in') return { kind: 'checked-in' };
  if (isClassCheckInAvailableToday(cls, ctx)) return { kind: 'check-in-available' };

  // With no state and no outcome the row is either still ahead of the
  // exhibitor, closed to them today, or was never run. Today-but-no-control
  // (self-check-in closed by the secretary, entry not accepted yet, class
  // relation unresolved) gets its own kind: "opens Saturday" ON Saturday reads
  // as a broken clock, and "not run" would be a lie — the run is still ahead.
  // A class whose trial has not replicated has no day to compare: it is neither
  // "opens on the day" nor "not run", and no check-in is offered (MYK9-1557).
  const dayState = trialDayState(cls.trialDate, cls.trialTimezone, ctx.now);
  if (!ctx.isPastShow && dayState === 'unknown') {
    // A show the exhibitor cannot read has no dates to wait for, and the row
    // already says "Class not published yet"; "check-in unavailable" there
    // reads as a fault. A readable show whose trial has not replicated keeps
    // the MYK9-1557 wording.
    return ctx.ordersById[cls.orderId]?.isShowUnreadable
      ? { kind: 'not-yet-eligible' }
      : { kind: 'day-unknown' };
  }
  const dayToday = dayState === 'today';
  const dayPast = isTrialDayPast(cls.trialDate, cls.trialTimezone, ctx.now);
  if (!ctx.isPastShow && dayToday) return { kind: 'closed-today' };
  if (!ctx.isPastShow && !dayPast) {
    // A day still ahead may promise check-in ONLY when the same eligibility
    // the day-of predicate applies would pass (entry accepted, class entered,
    // not unresolved, self check-in enabled) — otherwise a pending, disabled,
    // or unresolved row would claim check-in "opens" on a day it never will
    // (MYK9-568 round 3). The ineligible case renders nothing in that slot;
    // the dog-level status and the row's own date already tell the truth.
    return isClassCheckInEligibleAnyDay(cls, ctx)
      ? { kind: 'opens-later' }
      : { kind: 'not-yet-eligible' };
  }

  return { kind: 'not-run' };
}

/* ------------------------------------------------------------------ chip -- */

/** The exhibitor wording for `pending-payment` (`entryPresentation.ts`), for an offer with no wait-list card. */
export const OFFER_PAYMENT_NEEDED_LABEL = 'Payment needed';
/** A dog whose only entry was a wait-list offer that ran out (MYK9-3801). */
const OFFER_EXPIRED_LABEL = 'Offer expired';

export type DogChipKind =
  | 'cancelled'
  | 'pulled'
  | 'conflict'
  | 'in_ring'
  | 'at_gate'
  | 'checked_in'
  | 'partially_scored'
  | 'scored'
  | 'absent'
  | 'status';

export interface DogChipState {
  kind: DogChipKind;
  /** Exhibitor-facing text for the chip. */
  label: string;
  /**
   * Key into `ENTRY_STATUS_DESCRIPTORS` — the chip's icon and colour.
   *
   * Returned here rather than mapped in the component so there is ONE table:
   * a component-side map has to guess what `kind: 'status'` means and had
   * every accepted, waitlisted and rejected dog wearing pending's warning
   * colour under its own correct label.
   */
  status: string;
}

export interface DogChipContext {
  isPastShow: boolean;
  isShowCancelled: boolean;
}

/**
 * Classes that could still carry a check-in state — not settled, not excluded.
 *
 * Lifecycle exclusion runs through `isLiveByLifecycle`, the SAME predicate the
 * rows and the stats helpers use (MYK9-624), never the lossy `entryStatus`
 * enum, which has no `absent` member (MYK9-582 review round 3).
 */
function checkInBearingClasses(dog: MyShowDog): MyShowClass[] {
  return liveClasses(dog.classes).filter(cls => !isAccountedFor(cls));
}

/** The lifecycle filter, in one place for every caller in this module. */
function liveClasses(classes: MyShowClass[]): MyShowClass[] {
  return classes.filter(isLiveByLifecycle);
}

/**
 * Roll a dog's classes up into one chip.
 *
 * Precedence (exhibitor-my-shows-legibility): cancelled show, then the
 * strongest day-of signal across the classes, then scoring progress, then the
 * dog's own entry status. Day-of beats scoring on purpose — a dog in the ring
 * right now is what the exhibitor needs to see, not that one earlier class
 * already has a result.
 */
export function deriveDogChip(dog: MyShowDog, ctx: DogChipContext): DogChipState {
  if (ctx.isShowCancelled) return { kind: 'cancelled', label: 'Cancelled', status: 'not_accepted' };

  // Day-of signals, scoring progress and the entry-status fallback may only
  // come from classes the show still expects to run. A withdrawn row keeps
  // whatever `check_in_status` it had when it was pulled from the running
  // order, and letting that stale value speak made a mixed card read "Pulled"
  // at the dog level while its live class was still pending (MYK9-582 round 1).
  const live = liveClasses(dog.classes);
  if (live.some(cls => cls.checkInStatus === 'pulled')) {
    return { kind: 'pulled', label: CHECK_IN_LABEL.pulled, status: 'pulled' };
  }
  if (live.some(cls => cls.checkInStatus === 'conflict')) {
    return { kind: 'conflict', label: CHECK_IN_LABEL.conflict, status: 'conflict' };
  }
  if (live.some(cls => cls.checkInStatus === 'in-ring')) {
    return { kind: 'in_ring', label: CHECK_IN_LABEL['in-ring'], status: 'in_ring' };
  }
  if (live.some(cls => cls.checkInStatus === 'at-gate')) {
    return { kind: 'at_gate', label: CHECK_IN_LABEL['at-gate'], status: 'at_gate' };
  }

  const bearing = checkInBearingClasses(dog);
  if (bearing.length > 0 && bearing.every(cls => cls.checkInStatus === 'checked-in')) {
    return { kind: 'checked_in', label: CHECK_IN_LABEL['checked-in'], status: 'checked_in' };
  }

  if (getPartiallyScoredState(dog)) {
    return { kind: 'partially_scored', label: 'Partially scored', status: 'in-progress' };
  }

  // Settled without a score (every run absent/excused) is NOT "Scored" — there
  // is no result to show — so it gets its own chip before the scored check.
  if (isSettledWithoutScore(dog)) {
    // A dog withdrawn in the ring (a WD result on every run) reads Withdrawn, as its
    // rows do, not Absent. A mix of absent and WD runs stays Absent (MYK9-2770).
    const expected = live.filter(isExpectedClass);
    if (expected.length > 0 && expected.every(isWithdrawnResult)) return withdrawnChip(ctx);
    return { kind: 'absent', label: 'Absent', status: 'absent' };
  }

  // Every run settled AND at least one genuinely scored. Requiring `isScored`
  // on every row would drop a dog whose day finished with one result and one
  // excused run back to its entry status, which reads as "Accepted" long after
  // the dog is done.
  if (live.length > 0 && live.every(isAccountedFor) && live.some(cls => cls.isScored)) {
    return { kind: 'scored', label: 'Scored', status: 'completed' };
  }

  // Nothing left live: every class is settled by lifecycle (or by a WD
  // result). The dog's own `entryStatus` can still carry the ORDER's accepted
  // status here, which put "Accepted" over rows that all read withdrawn
  // (MYK9-621), so the chip speaks for the settled rows instead.
  if (live.length === 0 && dog.classes.length > 0) return settledChip(dog.classes, ctx);

  // An open wait-list offer holds the seat at `pending-payment`: nobody is
  // reviewing it, the exhibitor owes money (MYK9-2816). Its wait-list card is
  // not always on the page, so the chip says so itself. When someone else has to
  // pay, the dog is still waiting for its place.
  if (isOpenOfferOnly(dog.classes)) {
    return live.some(isOfferToPay)
      ? { kind: 'status', label: OFFER_PAYMENT_NEEDED_LABEL, status: 'pending' }
      : { kind: 'status', label: 'Waitlist', status: 'waitlist' };
  }

  // The collapsed `in_ring` kind never speaks for the dog here: a live check-in
  // column already returned above, so what is left is a stale day-of
  // `entry_status` (or a kind a reset left behind until reload) — MYK9-3174. A
  // day-of value means the entry was accepted.
  // Only a PENDING projection came from the stale day-of value; any other status
  // (move-up-requested, waitlist, ...) is the dog's own and stays as it is.
  const spoken = statusBesideExpiredOffers(dog, live);
  const staleRing = spoken.entryStatusKind === 'in_ring';
  const own = staleRing
    ? {
        entryStatus:
          spoken.entryStatus && spoken.entryStatus !== EntryStatus.PENDING
            ? spoken.entryStatus
            : EntryStatus.ACCEPTED,
        entryStatusKind: undefined,
      }
    : spoken;
  return {
    kind: 'status',
    label: entryStatusLabel(own, ctx),
    status: getStatusBadgeValue(own.entryStatus ?? EntryStatus.PENDING, own.entryStatusKind),
  };
}

/**
 * The dog's status, folded again from its live rows when it also holds an expired offer: that
 * row is PENDING for the secretary's sake and would put "Pending review" over an accepted dog.
 */
function statusBesideExpiredOffers(
  dog: MyShowDog,
  live: MyShowClass[]
): Pick<MyShowDog, 'entryStatus' | 'entryStatusKind'> {
  const [first, ...rest] = live.filter(
    (cls): cls is MyShowClass & { entryStatus: EntryStatus } => cls.entryStatus !== undefined
  );
  if (!first || !dog.classes.some(cls => settledLifecycleKind(cls) === 'offer_expired')) {
    return { entryStatus: dog.entryStatus, entryStatusKind: dog.entryStatusKind };
  }
  return rest.reduce<{ entryStatus: EntryStatus; entryStatusKind: EntryStatusKind | undefined }>(
    (fold, cls) => ({
      entryStatusKind: dominantStatusKind(
        fold.entryStatus,
        fold.entryStatusKind,
        cls.entryStatus,
        cls.entryStatusKind
      ),
      entryStatus: dominantStatus(fold.entryStatus, cls.entryStatus),
    }),
    { entryStatus: first.entryStatus, entryStatusKind: first.entryStatusKind }
  );
}

/**
 * The dog's entry-status label, through the same badge vocabulary the rest of
 * My Shows uses. `getEntryStatusBadgeLabel` returns undefined for the statuses
 * whose badge derives its own text (ACCEPTED chief among them), so fall back to
 * the canonical exhibitor label rather than rendering an empty chip.
 */
function entryStatusLabel(
  dog: Pick<MyShowDog, 'entryStatus' | 'entryStatusKind'>,
  ctx: DogChipContext
): string {
  const badgeLabel = getEntryStatusBadgeLabel(dog.entryStatus, {
    statusKind: dog.entryStatusKind,
    isPastShow: ctx.isPastShow,
    isShowCancelled: ctx.isShowCancelled,
  });
  return (
    badgeLabel ?? getEntryStatusStateLabel(dog.entryStatus ?? EntryStatus.PENDING, 'exhibitor')
  );
}

function isWithdrawnResult(cls: MyShowClass): boolean {
  return cls.resultStatus?.trim().toLowerCase() === 'withdrawn';
}

function withdrawnChip(ctx: DogChipContext): DogChipState {
  const settled = { entryStatus: EntryStatus.CANCELLED, entryStatusKind: 'withdrawn' as const };
  return {
    kind: 'status',
    label: entryStatusLabel(settled, ctx),
    status: getStatusBadgeValue(settled.entryStatus, settled.entryStatusKind),
  };
}

/**
 * The chip for a dog with no live class, folded from its settled rows with the
 * same precedence the grouping uses, so it names what happened to the classes.
 */
function settledChip(classes: MyShowClass[], ctx: DogChipContext): DogChipState {
  if (classes.every(cls => settledLifecycleKind(cls) === 'offer_expired')) {
    return { kind: 'status', label: OFFER_EXPIRED_LABEL, status: 'not_accepted' };
  }
  let entryStatus: EntryStatus | undefined;
  let entryStatusKind: EntryStatusKind | undefined;
  for (const cls of classes) {
    const settledKind = settledLifecycleKind(cls) ?? cls.entryStatusKind;
    // Beside other settled rows an expired offer says nothing: it is not a decline, and
    // REJECTED would outrank what did happen (withdrawn, pulled).
    if (settledKind === 'offer_expired') continue;
    const kind: EntryStatusKind = settledKind;
    const status = mapEntryStatusKindToUi(kind);
    if (entryStatus === undefined) {
      entryStatus = status;
      entryStatusKind = kind;
      continue;
    }
    entryStatusKind = dominantStatusKind(entryStatus, entryStatusKind, status, kind);
    entryStatus = dominantStatus(entryStatus, status);
  }
  const settled = { entryStatus: entryStatus ?? EntryStatus.CANCELLED, entryStatusKind };
  return {
    kind: 'status',
    label: entryStatusLabel(settled, ctx),
    status: getStatusBadgeValue(settled.entryStatus, settled.entryStatusKind),
  };
}
