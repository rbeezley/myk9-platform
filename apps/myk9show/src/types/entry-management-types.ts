import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { CheckInStatus } from '@/types/check-in-types';
import type { PullRefundDecision, PullTiming } from '@/features/payments/pullReconciliation';

export type BulkActionResult = boolean | void;

/**
 * Entry management types
 * Extracted from EntryManagementPage.tsx as part of DEBT-002 refactoring
 */

export interface EntryClass {
  /** Entry row id for mutation targets; class metadata is display-only here. */
  id: string;
  classId?: string | null;
  name: string;
  number: string;
  /** `classes.element` (Container, Interior, ...); absent when the read did not carry it. */
  element?: string | null;
  /** `classes.level` (Novice, Advanced, ...); absent when the read did not carry it. */
  level?: string | null;
  fee: number;
  jumpHeight?: string;
  trialType?: string;
  /** Which trial this class belongs to, for the registration queue's "Sat, Nov 9 · Trial 1" line. */
  trialId?: string | null;
  trialDate?: string | null;
  trialNumber?: string | null;
  handlerId?: string | null;
  /** MYK9-632: 'withdrawn' and 'scratched' (a pull) are DIFFERENT acts. */
  status: 'entered' | 'withdrawn' | 'scratched' | 'moved' | 'absent';
  /**
   * MYK9-632: the stored `withdrawal_reason_code` ('in_season' | 'judge_change'),
   * null on a pull, and `undefined` when the row predates migration
   * 20260918041700 (which is what puts the column on the view). Only ever
   * rendered for a withdrawal.
   */
  withdrawalReasonCode?: string | null | undefined;
  checkInStatus?: CheckInStatus;
  /**
   * MYK9-1757: who flagged a 'pulled' check-in: 'exhibitor' or 'staff'. Rides the same replicated
   * row as `checkInStatus`. null/undefined = unknown (offline, an older row, the online fallback).
   */
  checkInPulledBy?: string | null;
  checkInTime?: Date;
}

export interface EntryManagementEntry {
  id: string;
  registrationId: string;
  entryNumber: string;
  showId: string;
  dogId: string;
  dogName: string;
  /** The dog's registered name when `dogName` is its call name, so search finds either (MYK9-1733). */
  dogRegisteredName?: string;
  ownerName: string;
  ownerEmail: string;
  handlerName: string;
  /**
   * MYK9-824 round 3. The name of the PERSON `handler_id` names, straight
   * from the join -- distinct from `handlerName`, which is the printed text
   * the paperwork shows. When a mail-in typed handler had no person match,
   * `handler_id` falls back to the dog's owner (MYK9-824), so this is then
   * the owner's own name. The Show Desk roster keys and labels a person by
   * THIS field; `handlerName` stays what is shown per entry.
   */
  handlerPersonName?: string | null;
  handlerId?: string | null;
  handlerAuthUserId?: string | null;
  ownerId?: string | null;
  ownerAuthUserId?: string | null;
  classes: EntryClass[];
  totalFee: number;
  paidAmount: number;
  /**
   * MYK9-639: set on the DESTINATION of a move-up, pointing at the entry that
   * holds this run's money. The destination is created money-neutral, so every
   * count and total here resolves it via `@/features/financial/moneyRoot`.
   */
  movedFromEntryId?: string | null | undefined;
  /** An expired offer since replaced (MYK9-3791): history, with no status left to change. */
  supersededOffer?: true | undefined;
  /** MYK9-1162: the server's verdict that this entry awaits a registration number. */
  awaitingRegistrationNumber?: boolean | undefined;
  /**
   * MYK9-1930: made on this device and not uploaded yet. The server gives the entry its form
   * when it syncs; until then there is no form to record a payment on.
   */
  savedOnDeviceOnly?: boolean | undefined;
  /**
   * MYK9-639: the entry this row's money was read FROM, stamped once by
   * `withEntryManagementMoneyRoots`. Equal to `id` for everything that was never
   * moved up. A refund, comp or discount must be issued against THIS id — the
   * Stripe intent lives there and nowhere else.
   */
  moneyRootEntryId?: string | undefined;
  /**
   * MYK9-639: true when the money root could not be reached (a source outside
   * the loaded scope, or a broken chain), so the figures on this row are its own
   * and are probably wrong. A surface showing money must SAY so rather than
   * render a confident $0.
   */
  moneyRootUnresolved?: boolean | undefined;
  entryStatus: EntryStatus;
  /** Raw DB `entry_status` before UI-enum projection. Needed by
   * `deriveEntryPresentation` for the owner-approved review-lane overrides
   * (`paid`/`promotion-expired`) that the UI enum folds away. */
  rawEntryStatus?: string | null;
  /**
   * Raw DB `payment_status` before UI-enum projection, for the same reason
   * `rawEntryStatus` exists: `mapPaymentStatus` folds the generic `'paid'` onto
   * `PAID_ONLINE`, so by the time the UI sees the enum it can no longer tell a Stripe
   * payment from one whose channel was never recorded (F18).
   */
  rawPaymentStatus?: string | null;
  /** Scoring facts (entries.is_scored / entries.result_status) — a scored
   * entry can carry these while entryStatus is still ACCEPTED (scoring
   * doesn't always flip lifecycle status to COMPLETED), so guards that only
   * check entryStatus === COMPLETED can miss a real recorded result. */
  isScored?: boolean | null;
  /** `entries.is_in_ring`: the dog is in the ring now (Change class reads it with the check-in). */
  isInRing?: boolean | null;
  resultStatus?: string | null;
  paymentStatus: PaymentStatus;
  submittedAt: Date;
  lastUpdated: Date;
  notes?: string;
  armbandNumber?: string;
  confirmationNumber?: string;
  comped?: boolean;
  compedReason?: string;
  withdrawalReason?: string;
  /**
   * MYK9-632: the recognised WITHDRAWAL reason code ('in_season' | 'judge_change'),
   * null on a pull and on every row written before that migration. Distinct from
   * `withdrawalReason`, which is free-text secretary notes.
   */
  withdrawalReasonCode?: string | null;
  enrollmentPaymentStatus?: PaymentStatus | null;
  /** MYK9-1637: server-derived `entries.card_paid`; see `resolveEffectivePaymentStatus`. */
  cardPaid?: boolean;
  /**
   * MYK9-2736: this class alone was refunded at the desk while the form's other classes stay paid
   * (`withClassRefundAttribution`), so its badge reads Refunded, not the form's Partial Refund.
   */
  classRefunded?: boolean;
  enrollmentPaymentReference?: string | null;
  /** The person who placed the entry form (`enrollments.handler_id`), whose money the form is (MYK9-1937). */
  enrollmentPayerId?: string | null;
  /**
   * MYK9-2695: `enrollments.total_amount`, in integer CENTS. Its sibling `enrollmentPaidAmount`
   * (`enrollments.paid_amount`) and `show_payments.amount` are DOLLARS. A consistent convention
   * (production, 2026-12-02: every paid form has total = 100 x paid), not drift: compare them in
   * one unit, as `enrollmentGrouping.ts` does with `totalAmountUnit`.
   */
  enrollmentTotalAmount?: number | null;
  /** `enrollments.paid_amount`, in DOLLARS (see `enrollmentTotalAmount`). */
  enrollmentPaidAmount?: number | null;
  /** MYK9-1637: card money the form holds (cents), from succeeded Stripe orders. */
  enrollmentCardCoveredCents?: number | null;
  enrollmentRefundAmount?: number | null;
  enrollmentRefundNotes?: string | null;
  enrollmentRefundedAt?: string | null;
  /** entries.payment_method — 'online' marks Stripe-paid (refundable) entries */
  paymentMethod?: string | null;
  /** Entry-level Stripe refund in dollars, issued via stripe-refund-entry */
  refundAmount?: number | null;
  /** MYK9-2303: `entries.club_refunded_amount`, dollars the club paid back directly after the payout. */
  clubRefundedAmount?: number | null;
  /** `entries.discount_amount` in dollars; the club-refund cap is fee minus discount minus refunds. */
  discountAmount?: number;
  refundedAt?: string | null;
  /** Stripe charge this entry was paid under — the per-ORDER grouping key for
   * online entries, which have no registrationId */
  stripePaymentIntentId?: string | null;
  /** Post-show pull reconciliation metadata. Null timing deliberately disables a default. */
  pullReason?: string | null;
  pulledAt?: string | null;
  pullTiming?: PullTiming;
  refundDecision?: PullRefundDecision | null;
  /**
   * MYK9-2099: the saved refund decisions could not be read, so `refundDecision` being null says
   * nothing. Refund controls are held and the row is not counted as a refund to decide.
   */
  refundDecisionUnknown?: boolean;
}

export interface EntryManagementShow {
  id: string;
  name: string | null;
  start_date: string | null;
  end_date: string | null;
  entry_close_date?: string | null;
  /** shows.entry_close_time (HH:MM); absent reads as the 23:59 whole-day default. */
  entry_close_time?: string | null;
  /** The show's trials; the first one's zone is the show's entry-window zone. */
  trials?: { id: string; date: string | null; timezone: string | null }[] | null;
}

export interface BulkAction {
  type: 'status_change' | 'payment_update' | 'send_notification' | 'export';
  data: Record<string, unknown>;
}

export interface EntryStats {
  total: number;
  pending: number;
  accepted: number;
  waitlist: number;
  revenue: number;
  outstanding: number;
}

export interface CheckInDialogState {
  open: boolean;
  entry: EntryManagementEntry | null;
  classEntry: EntryClass | null;
}

/** Extras a caller can hang on a single entry-status change. */
export interface StatusChangeOptions {
  /** MYK9-2712: the recognised reason code a secretary Withdraw stores ('in_season' | 'judge_change'). */
  withdrawalReasonCode?: string;
  /**
   * Called with the live entry once the change can no longer be undone from its toast and
   * the entry still has that status. Never called for a change that shows no Undo.
   */
  onStood?: (entry: EntryManagementEntry) => void;
}

/** Extras a caller can hang on a bulk entry-status change. */
export interface BulkStatusChangeOptions {
  /**
   * Called once with the entries whose change can no longer be undone from the bulk toast and
   * that still have that status (as decided, armband included). Never called after Undo.
   */
  onStood?: (entries: EntryManagementEntry[]) => void;
  /** The toast line after a full success, given how many entries changed ("3 entries accepted. 2 forms still need review."). */
  successMessage?: (changed: number) => string;
}

export type BulkStatusChangeHandler = (
  entryIds: string[],
  status: EntryStatus,
  onFullSuccess?: () => void,
  options?: BulkStatusChangeOptions
) => Promise<boolean>;

export interface ArmbandDialogState {
  open: boolean;
  entry: EntryManagementEntry | null;
  value: string;
  error?: string | null;
  /** `value` came from "next armband", not from the secretary's typing. */
  autoFilled?: boolean;
}

export interface BulkActionDialogState {
  open: boolean;
  action: string | null;
}
