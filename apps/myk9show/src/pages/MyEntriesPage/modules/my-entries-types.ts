/**
 * Types for MyEntriesPage
 * @module MyEntriesPage/types
 */

import type { PaidAs } from '@/features/payments/pullOutMoney';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { CheckInStatus } from '@/types/check-in-types';
import type { ResultStatus } from '@/components/common/ResultBadge';
import type { EntryStatusKind } from '@/services/entryDisplay/entryDisplaySelectors';
import type { ShowMoneyKind } from './showMoneyState';

/**
 * Represents a class entry within a show registration
 */
export interface EntryClass {
  /** Entry row id (one dog in one class) — used as `p_entry_id` for check-in. */
  id: string;
  /** Source entry id when this class was created by a move-up. */
  movedFromEntryId?: string | null | undefined;
  deletedAt?: string | null | undefined;
  /**
   * Refund recorded against THIS entry row (dollars) and when. A refund belongs
   * to the entry it was issued for, so a withdrawn class can say so on its own
   * row instead of the note landing under a live one (MYK9-2674).
   */
  refundAmount?: number | null | undefined;
  refundedAt?: Date | undefined;
  /** Status of this entry row; dog/order summaries may be dominated by a sibling row. */
  entryStatus?: EntryStatus | undefined;
  /** Canonical kind retained beside the lossy UI enum for honest display copy. */
  entryStatusKind: EntryStatusKind;
  /** The class being entered. Distinct from `id`; drives the self-check-in cascade. */
  classId?: string | undefined;
  /**
   * True only for a placeholder row emitted while this entry row's `class`
   * join hasn't replicated yet (partial-replication window) — its money
   * fields are real, but its class identity (`name`/`number`/`classId`) is
   * not. Must gate class-scoped ACTIONS (check-in) so an unresolved row never
   * exposes a control for a class it doesn't actually know it belongs to;
   * money math (`buildOrderBalance`) is unaffected by this flag.
   */
  unresolved?: boolean | undefined;
  /**
   * The unpaid entry row an open wait-list offer created (`pending-payment`).
   * My Shows leaves it to the wait-list card when that card is on the page
   * (`hideOffersShownOnWaitlistCards`, MYK9-2811).
   */
  isOpenWaitlistOffer?: boolean | undefined;
  name: string;
  number: string;
  fee: number;
  /** Trial date for this class row, distinct from the show start date. */
  trialDate?: Date | undefined;
  /** classes.start_time as stored ('9:00 AM' or 'HH:MM'); orders same-day rows (MYK9-1193). */
  startTime?: string | undefined;
  /** classes.ring: where the class runs ("Ring 2", "Gym"), once the secretary posts it (MYK9-3294). */
  ring?: string | undefined;
  /** trials.name — the display label (MYK9-704). */
  trialName?: string | undefined;
  /** Trial number assigned by the show secretary/registry. */
  trialNumber?: string | undefined;
  /**
   * IANA timezone of the trial this class belongs to, already resolved through
   * `getTrialTimezone` (so it is always a valid zone, never a raw column
   * value). "Today" for the show-day check-in gate is the TRIAL's calendar
   * day in this zone, never the device's — see `dayCheckIn.isTrialDayToday`.
   */
  trialTimezone?: string | undefined;
  jumpHeight?: string | undefined;
  /** Trial discipline (e.g. "Scent Work", "Agility"); gates the jump-height field. */
  trialType?: string | undefined;
  runOrder?: number | undefined;
  /** MYK9-632: 'withdrawn' and 'scratched' (a pull) are DIFFERENT acts. */
  status: 'entered' | 'withdrawn' | 'scratched' | 'moved' | 'absent';
  /**
   * MYK9-632: the stored `withdrawal_reason_code` ('in_season' | 'judge_change'),
   * null on a pull, and `undefined` when the row predates migration
   * 20260918041700 (which is what puts the column on the view). Only ever
   * rendered for a withdrawal.
   */
  withdrawalReasonCode?: string | null | undefined;
  /** Denormalized handler display name; may differ from the dog owner when a proxy handles the dog. */
  handler?: string | undefined;
  /** `entries.handler_id`: null is a typed-in handler, undefined is "the row did not carry it" (MYK9-2311). */
  handlerId?: string | null | undefined;
  /** The dog's `owner_id` / `co_owner_id` when the read carried them (MYK9-2311). */
  dogOwnerId?: string | null | undefined;
  dogCoOwnerId?: string | null | undefined;
  /**
   * This ROW's own payment status. Money math must run per row: an order can
   * mix paid and pending class rows, and collapsing them to the first row's
   * status is what produced the My Shows vs My Payments contradiction
   * (exhibitor-money-clarity). See `buildOrderBalance`.
   *
   * This is the DISPLAY status: `resolveEffectivePaymentStatus` folds it
   * against the order's registration, which deliberately downgrades a truly
   * paid row to PENDING when a sibling entry on the same registration still
   * owes (MYK9-495's secretary-attention direction). That fold is wrong for a
   * "did this row's money arrive" question — see `rawPaymentStatus`.
   */
  paymentStatus?: PaymentStatus | undefined;
  /**
   * This ROW's own `entries.payment_status` column, mapped but never folded
   * against the order/registration status. Ground truth for whether THIS
   * row's money arrived, independent of a sibling entry's balance — the paid
   * confirmation strip (`derivePaidStrip`) reads this instead of
   * `paymentStatus`, or a paid row disappears from the banner whenever a
   * sibling on the same registration is still unpaid (MYK9-804).
   */
  rawPaymentStatus?: PaymentStatus | undefined;
  /** This ROW's own raw `entries.payment_method` (DB vocabulary). */
  paymentMethod?: string | null | undefined;
  checkInStatus?: CheckInStatus | undefined;
  checkInTime?: Date | undefined;
  /** Whether this entry has been scored */
  isScored?: boolean | undefined;
  /** Result status: qualified, nq, absent, excused, withdrawn */
  resultStatus?: ResultStatus | undefined;
  /** Search time in seconds */
  searchTimeSeconds?: number | undefined;
  /** Total faults */
  totalFaults?: number | undefined;
  /** Final placement */
  finalPlacement?: number | undefined;
  /** Class result release marker; changes when secretary releases or re-releases results. */
  resultsReleasedAt?: string | undefined;
  /** Dogs that ran in this class (`classes.scored_count`): the "of N" in "2nd of 14". */
  classScoredCount?: number | undefined;
  /** `classes.judge_signed_off_at`: the result reads preliminary until it is set (MYK9-2709). */
  judgeSignedOffAt?: string | null | undefined;
  /** Optional dog photo URL for result-card rendering. */
  dogImageUrl?: string | undefined;
  /**
   * `entries.special_requests`. Read for one thing: the note a declined class
   * change leaves behind (`declinedClassChangeReason`).
   */
  specialRequests?: string | undefined;
}

/**
 * One dog's slice of a grouped order card: identity + its own nested classes.
 * A single-dog order still populates a one-element `dogs` array on `MyEntry`
 * so the My Shows cards have one shape to render regardless of dog count.
 */
export interface MyEntryDogGroup {
  /** Stable row id for this dog within the order (first merged class row's id). */
  id: string;
  dogId: string;
  dogName: string;
  /** Dog's armband number for this show, shared across class rows when assigned. */
  armband?: string | undefined;
  classes: EntryClass[];
  /** Dominant status across this dog's own classes (see `dominantStatus`). */
  entryStatus: EntryStatus;
  /** Dominant canonical kind retained beside the lossy UI enum. */
  entryStatusKind?: EntryStatusKind | undefined;
  /**
   * Refund recorded against THIS dog's rows (dollars) that no single class
   * carries, or null. A one-class row's refund lives on that class instead, so
   * `refundNotesByDog` / `refundNotesByClass` place it from the classes as they
   * are NOW (a check-in pull moves it without a reload, MYK9-2674). Kept per dog
   * so a two-dog order refunded for one dog never paints the other dog's card.
   */
  refundAmount?: number | null | undefined;
  /** Latest refund date across this dog's rows that no single class carries. */
  refundedAt?: Date | undefined;
}

/**
 * Row-level money truth for one grouped order card.
 *
 * `groupEntriesByOrder` merges per-class rows for display, but the money
 * figures below are derived from the RAW per-class rows via the same
 * `summarizeEntryBalances` selector the page summary and My Payments use, so
 * a mixed-payment order tells ONE story: card status, card amount, card pay
 * link and the page summary all agree (exhibitor-money-clarity).
 */
export interface MyEntryBalance {
  /** Reconciled order payment status — PENDING if ANY row is still pending. */
  paymentStatus: PaymentStatus;
  /** Method of the first still-pending row, else the first row's method. */
  paymentMethod: string | null;
  /** Amount due (cents) per the canonical selector — matches the page summary. */
  amountDueCents: number;
  onlineDueCents: number;
  payAtShowDueCents: number;
  /** Method of the rows carrying the pay-at-show portion, if any. */
  payAtShowMethod: string | null;
  /** Entry-row ids that actually owe an ONLINE balance — the pay link's target. */
  dueEntryIds: string[];
  /** Root entry ids used by checkout; distinct from visible destination rows. */
  paymentEntryIds?: string[] | undefined;
  /** True when the original move-up payment row was not available in this read. */
  moneyRootUnresolved?: boolean | undefined;
}

/**
 * Represents a user's entry — grouped to one card per online order
 * (`registrationId`; entries with no registration fall back to a show+dog
 * grouping so nothing disappears — see `groupEntriesByOrder`). `dogName` /
 * `dogId` / `armband` / `classes` mirror the *first* dog on the order for
 * back-compat with single-dog rendering and callers that only care about
 * "the" dog; `dogs` holds every dog on the order and `classes` is the
 * flattened union of every dog's classes (kept in lockstep by
 * `updateEntryCheckIn`).
 */
export interface MyEntry {
  id: string;
  /** Null for secretary/mail-in entries with no linked online registration. */
  registrationId: string | null;
  showId: string;
  showName: string;
  /** The show row is not readable by this exhibitor (a draft); it has no name or date (MYK9-1147). */
  isShowUnreadable?: boolean | undefined;
  /** True when the show cascade tombstoned this entry; displayed as cancelled. */
  isShowCancelled?: boolean | undefined;
  /** Back in draft (MYK9-3434): readable to this entrant, but not open to add entries. */
  isShowHidden?: boolean | undefined;
  /** The secretary closed the show out (`shows.status = 'completed'`, MYK9-778). */
  isShowClosedOut?: boolean | undefined;
  /** Absent when the show is unreadable; never a stand-in such as today. */
  showDate?: Date | undefined;
  /** Final calendar day the show runs; absent for legacy/single-day rows. */
  showEndDate?: Date | undefined;
  location: {
    venue: string;
    city: string;
    state: string;
    /** `shows.location`: the street address; absent or empty when none is stored. */
    street?: string | undefined;
  };
  dogName: string;
  dogId: string;
  /** Dog's armband number for this show, shared across class rows when assigned. */
  armband?: string | undefined;
  /** Flattened classes across every dog on the order. */
  classes: EntryClass[];
  /** Every dog on this order, in submission order. Length 1 for a single-dog order. */
  dogs: MyEntryDogGroup[];
  totalFee: number;
  entryStatus: EntryStatus;
  /** Canonical kind retained beside the lossy UI enum for honest display copy. */
  entryStatusKind?: EntryStatusKind | undefined;
  /**
   * Order-level payment status. Populated by `groupEntriesByOrder` from the
   * reconciled `balance` below — never "first row wins". Optional `balance`
   * absence (hand-built fixtures) falls back to this value.
   */
  paymentStatus: PaymentStatus;
  /**
   * Row-level money truth for this order. Absent only on hand-built fixtures
   * that never went through `groupEntriesByOrder`; consumers must fall back to
   * `paymentStatus`/`totalFee` (see `getOrderOnlinePrompt`).
   */
  balance?: MyEntryBalance | undefined;
  /** Raw `entries.payment_method` (DB vocabulary: 'online' | 'cash' | 'check' |
   * 'waived' | 'secretary_paid' | 'group_payment' | null). Drives the cash/check
   * "pay at show" status vs the online "Finish Payment" CTA (4.C). */
  paymentMethod?: string | null;
  /** Entry-level refund facts retained for cancelled-show reconciliation. */
  refundAmount?: number | null | undefined;
  refundedAt?: Date | undefined;
  confirmationNumber?: string | undefined;
  entryCloseDate?: Date | undefined;
  /** shows.entry_close_time (HH:MM); absent reads as the 23:59 whole-day default. */
  entryCloseTime?: string | undefined;
  /** The show's entry-window zone (its first trial's), not the zone of the order's own trials. */
  entryWindowTimezone?: string | undefined;
  /** shows.allow_class_changes_after_close; absent reads as allowed (the server still decides). */
  allowClassChangesAfterClose?: boolean | undefined;
  /** shows.allow_same_day_move_ups; absent reads as allowed (the server still decides). */
  allowSameDayMoveUps?: boolean | undefined;
  submittedAt: Date;
  lastUpdated: Date;
}

/**
 * Computed statistics for entries
 */
export interface MyEntryStats {
  total: number;
  accepted: number;
  pending: number;
  /** Entries belonging to a non-past (current or future) show. */
  upcoming: number;
  /** Distinct shows whose final day is before today. */
  completedShows: number;
  /** Distinct shows running today or in the future. */
  upcomingShows: number;
  /** Accepted entries belonging to a non-past/current-or-upcoming show. */
  currentAcceptedEntries: number;
  /** Pending-review entries belonging to a non-past/current-or-upcoming show. */
  currentPendingEntries: number;
  acceptedPaid: number;
  acceptedUnpaid: number;
  needsAction: number;
  /** Fees for non-past accepted or pending-review entries only. */
  currentFees: number;
  /** Unpaid fees for non-past accepted or pending-review entries only. */
  currentAmountDue: number;
  /** All-time fees across every loaded user entry. */
  totalFees: number;
  paidFees: number;
  unpaidFees: number;
  acceptedPercent: number;
  paidPercent: number;
  needsActionPercent: number;
}

/**
 * Dialog state for check-in status
 */
export interface CheckInDialogState {
  open: boolean;
  entry: MyEntry | null;
  classEntry: EntryClass | null;
}

/**
 * Dialog state for entry edit.
 *
 * A show can carry several editable orders. When it does, `entry` starts null
 * and `orders` holds the candidates so the dialog can open on a picker first
 * (design D9); with one order `entry` is set directly and `orders` is absent.
 */
export interface EditDialogState {
  open: boolean;
  entry: MyEntry | null;
  orders?: MyEntry[] | undefined;
}

/**
 * Dialog state for receipt. Same two shapes as `EditDialogState`: one order
 * opens its receipt directly, several open the orders list stage first.
 */
export interface ReceiptDialogState {
  open: boolean;
  entry: MyEntry | null;
  orders?: MyEntry[] | undefined;
  /**
   * The show group's money state at the moment the dialog was opened, carried
   * so the orders CHOOSER states amounts from the one derivation rather than
   * re-reading the rows. Without it the exhibitor followed the "amounts are
   * hidden" notice into a list that printed the exact figure it withheld
   * (MYK9-629 round 1). The RECEIPT document itself is not gated — decision
   * (a) — only the money words and figures around it.
   */
  moneyKind?: ShowMoneyKind | undefined;
}

/**
 * The one class the exhibitor asked to leave, from the row that owns it
 * (MYK9-631 AC3). Identified by `entries.id`, never by an order — the order
 * picker that used to stand between the card and this act is what MYK9-631
 * deletes.
 */
export interface LeaveClassTarget {
  /** The class row's `entries.id` — the row `withdrawEntry` writes. */
  classId: string;
  className: string;
  /**
   * The row's own "when" column (trial date, and trial number when the show ran
   * more than one). Display only. Two trials of one show can run a class with
   * the SAME display name, so without this the chooser's three steps — and the
   * row control's accessible name — cannot tell them apart.
   */
  classWhen?: string | undefined;
  dogName: string;
  dogId: string;
  /**
   * `MyShowDog.id` of the card the control sits in — unique per rendered card,
   * unlike `dogId`, which one dog entered in two shows shares. Focus goes to
   * that card's anchor once the write lands (MYK9-658, `dogCardAnchor.ts`).
   */
  dogCardId: string;
  /** Resolves the show's withdrawal rulebook. */
  showId: string;
  /** MYK9-2001: the row's own recorded fee, in dollars, for "what you paid". */
  entryFee: number;
  /** MYK9-2001: how the row's own money arrived; null while nothing has been paid. */
  paidAs: PaidAs | null;
}

/** Dialog state for leaving one class. */
export interface LeaveClassDialogState {
  open: boolean;
  target: LeaveClassTarget | null;
}

/**
 * Tab filter options
 */
/**
 * The My Shows tab strip runs on ONE axis: time. `upcoming` and `completed`
 * partition `all` — every entry sits in exactly one of them, and the counts sum
 * to the total.
 *
 * Entry status is a separate, composable question (see `EntryStatusFilter`).
 * The two used to share this strip as six sibling tabs, which meant each axis
 * independently accounted for every entry: the counts summed to double the
 * total, and picking a status then a time replaced the filter rather than
 * refining it, so "accepted AND still ahead of me" could not be expressed.
 * See docs/plan-ia-exhibitor-surface.md, Phase A.
 */
export type EntryTabFilter = 'all' | 'upcoming' | 'completed';

/** Entry-status filter, composed WITH the time tab rather than replacing it. */
export type EntryStatusFilter = 'any' | 'pending' | 'accepted' | 'waitlist';

/**
 * Entry update event from real-time subscription
 */
export interface EntryUpdateEvent {
  type: string;
  entryId: string;
  changes: Record<string, unknown>;
}
