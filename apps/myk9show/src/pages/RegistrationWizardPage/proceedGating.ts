/**
 * Pure gating logic for the registration wizard's Next button.
 *
 * `proceedBlockedReason` is the single source of truth for step advancement:
 * `null` means the step can proceed; a string is the plain-English reason
 * rendered next to the disabled Next button. INTENT: a greyed-out button must
 * say why — exhibitors should never be left guessing what the wizard wants.
 */

/** Alert on the Classes step after the last class is removed from Payment. */
export const EMPTY_ENTRY_NOTICE = 'No classes left in this entry.';
/** Classes footer while a class pick, "Apply to all trials" or its Undo is still writing (MYK9-3092, MYK9-3881). */
export const CLASS_COPY_BUSY_REASON = 'Finishing your classes. One moment.';
/** Classes footer while the entry cart cannot be opened (MYK9-2985). */
export const CART_OPEN_FAILED_REASON =
  'We couldn\u2019t open your entry. Use Try again above, then pick your classes.';
const EMPTY_ENTRY_PAYMENT_REASON = 'No classes left. Go back to Classes to pick one.';
/** MYK9-3291: Payment footer while a card pick waits on the club's card check. */
export const PAYMENT_METHOD_SETTLING_REASON =
  'Checking whether this club takes cards online. Please wait, then try again.';

/** MYK9-3666: the class's own row asks; this points at it. */
export const FULL_CHOICE_REASON =
  'A class you picked has filled or changed. Choose what to do with it, or untick it, to continue.';

/** The same question on Payment, where only Classes can answer it. */
export const FULL_CHOICE_PAYMENT_REASON =
  'A class you picked has filled or changed. Go back to Classes to choose what to do with it.';

/** MYK9-3827: an entry is never taken without an agreement to accept. */
export const AGREEMENT_MISSING_REASON =
  'The entry agreement for this show is not set up yet, so we cannot take this entry. Please contact myK9Show support.';

/** MYK9-3844: the secretary confirms the signed paper form by ticking; it is never ticked for them. */
export const AGREEMENT_UNTICKED_REASON =
  'Please review and agree to the entry agreement to continue.';
export const SIGNED_FORM_UNTICKED_REASON =
  'Check that the entry form is signed, then tick the entry agreement box to continue.';

const CHECKING_CLASSES_REASON = 'Checking class availability. Please wait, then try again.';

export interface ProceedGatingContext {
  stepId: string;
  selectedDogsCount: number;
  ownerSelectionOk: boolean;
  hasSelectedClasses: boolean;
  entryCount: number;
  unassignedHandlerCount: number;
  /** MYK9-2021: same-class handler questions with no answer yet (Classes step, exhibitor). */
  unansweredHandlerClashCount: number;
  /** MYK9-3176: the first unanswered question, naming both dogs and the class. */
  handlerClashQuestion?: string | null | undefined;
  /** MYK9-2985: the entry cart failed to open, so every class is unavailable until Try again works. */
  cartOpenFailed: boolean;
  /** MYK9-3666: a full class still needs the secretary's choice (staff). Payment sends her back to Classes for it. */
  fullChoiceUnanswered?: boolean | undefined;
  /** MYK9-3666: Payment is asking the server again how full the classes are (staff). */
  checkingClasses?: boolean | undefined;
  /** MYK9-3666: why this payment or a waitlist place cannot be taken without the server, or null. */
  needsServerReason?: string | null | undefined;
  /** MYK9-3092/3881: a class pick, copy or undo is mid-write; Next waits so Payment reads the settled entry. */
  classCopyBusy?: boolean | undefined;
  totalFees: number;
  hasPaymentMethod: boolean;
  /** MYK9-3291: a card pick waits on the club's card check; what would be filed is not settled. */
  paymentMethodSettling?: boolean | undefined;
  needsAgreement: boolean;
  /**
   * An agreement may apply but the query FAILED, so we do not know whether one
   * is required. Distinct from `agreementMissing`, where the read succeeded.
   */
  agreementUnavailable: boolean;
  /** MYK9-3827: the read answered and this registry has no agreement, so there is nothing to sign. */
  agreementMissing: boolean;
  /** An agreement may apply and is still fetching — the checkbox is a skeleton. */
  agreementLoadingNow: boolean;
  agreedToEntryAgreement: boolean;
  /** MYK9-3844: staff are keying an exhibitor's paper form. */
  agreementOnBehalf?: boolean | undefined;
  capacityReady: boolean;
  /**
   * False while the show's entry-window timezone is still being read from the
   * trial store. The day-of-show fee tier is decided in that zone, and until it
   * resolves the rule answers with the `America/New_York` fallback — so the
   * amount on screen may be a tier the server will not charge, and the offline
   * desk path would WRITE that amount with no server to correct it (MYK9-642
   * L-F1).
   */
  entryWindowTimezoneReady: boolean;
  /**
   * The zone could not be READ, as opposed to not having been read yet — the
   * same split `capacityUnavailable` makes below, for the same reason: "please
   * wait" describes a wait that never ends, and on the offline desk path that
   * is the difference between "a moment" and "this device cannot take entries
   * until you reload" on show day (MYK9-642 N-F3).
   */
  entryWindowTimezoneUnavailable: boolean;
  blockedClassCount: number;
  /**
   * True when availability could not be read at all (offline, or the query
   * failed) rather than merely still loading. Separates "wait a moment" from
   * "we cannot check", which never resolves on its own.
   */
  capacityUnavailable: boolean;
  /** MYK9-3064: why the club waivers stop the entry (loading, unreadable, not ticked), or null. */
  waiversBlockedReason?: string | null | undefined;
}

/** Names the dogs and class, then says where the answer goes (MYK9-3176). */
export function handlerClashReason(count: number, question?: string | null): string {
  const more = count > 1 ? ` (${count} questions to answer)` : '';
  if (!question) {
    return `Choose who handles the second dog, or Decide at the show, to continue.${more}`;
  }
  return `${question} Answer it below.${more}`;
}

function handlerReason(count: number): string {
  return count === 1
    ? 'Assign a handler to the remaining entry to continue.'
    : `Assign a handler to each entry to continue (${count} remaining).`;
}

/** True when the handler question is the reason Next is blocked (higher-priority reasons win). */
export function handlerClashIsBlocking(
  ctx: Pick<
    ProceedGatingContext,
    | 'stepId'
    | 'hasSelectedClasses'
    | 'cartOpenFailed'
    | 'classCopyBusy'
    | 'unansweredHandlerClashCount'
  >
): boolean {
  return (
    ctx.stepId === 'class-selection' &&
    !ctx.cartOpenFailed &&
    !ctx.classCopyBusy &&
    ctx.hasSelectedClasses &&
    ctx.unansweredHandlerClashCount > 0
  );
}

export function proceedBlockedReason(ctx: ProceedGatingContext): string | null {
  switch (ctx.stepId) {
    case 'dog-selection':
      if (ctx.selectedDogsCount === 0) return 'Select at least one dog to continue.';
      if (!ctx.ownerSelectionOk) {
        return 'All dogs in one entry must share the same owner. Remove the mismatched dogs or enter them separately.';
      }
      return null;
    case 'class-selection':
      // Outranks "select a class": with the cart closed no class can be picked,
      // so asking for one hides the real problem (MYK9-2985).
      if (ctx.cartOpenFailed) return CART_OPEN_FAILED_REASON;
      if (ctx.classCopyBusy) return CLASS_COPY_BUSY_REASON;
      if (!ctx.hasSelectedClasses) return 'Pick a class to continue.';
      if (ctx.fullChoiceUnanswered) return FULL_CHOICE_REASON;
      if (ctx.unansweredHandlerClashCount > 0) {
        return handlerClashReason(ctx.unansweredHandlerClashCount, ctx.handlerClashQuestion);
      }
      if (ctx.unassignedHandlerCount > 0) {
        return handlerReason(ctx.unassignedHandlerCount);
      }
      return null;
    case 'payment':
      // An entry with no classes has nothing to submit or total. The wizard
      // also returns to Classes when the last one is removed (MYK9-1289); this
      // keeps Submit off for any other way of arriving here empty.
      if (ctx.entryCount === 0) return EMPTY_ENTRY_PAYMENT_REASON;
      // First: without the show's timezone there is no trustworthy total to
      // agree to, so nothing below this can be decided either. Unavailable
      // outranks loading — never ask someone to wait for a failed read.
      if (ctx.entryWindowTimezoneUnavailable) {
        return 'We could not load this show\u2019s details, so we cannot work out the entry fee. Check your connection, then restart the app.';
      }
      if (!ctx.entryWindowTimezoneReady) {
        return 'Loading show details. Please wait, then try again.';
      }
      if (ctx.capacityUnavailable) {
        return 'We could not confirm which classes still have room, so we cannot total this entry yet. Check your connection and try again, or go back and re-pick the classes.';
      }
      if (!ctx.capacityReady) {
        return CHECKING_CLASSES_REASON;
      }
      if (ctx.blockedClassCount > 0) {
        return 'Remove the full class that does not accept a waitlist to continue.';
      }
      if (ctx.checkingClasses) return CHECKING_CLASSES_REASON;
      if (ctx.fullChoiceUnanswered) return FULL_CHOICE_PAYMENT_REASON;
      if (ctx.totalFees > 0 && !ctx.hasPaymentMethod) {
        return 'Choose a payment method to continue.';
      }
      if (ctx.needsServerReason) return ctx.needsServerReason;
      if (ctx.totalFees > 0 && ctx.paymentMethodSettling) return PAYMENT_METHOD_SETTLING_REASON;
      if (ctx.agreementUnavailable) {
        // Never waived — entering a show requires agreeing to the organization's
        // terms. But say what is actually wrong, and point at the retry that is
        // now rendered in place of the checkbox.
        return 'We could not load the entry agreement, so we cannot take this entry yet. Check your connection, then use Try again in the message above.';
      }
      if (ctx.agreementLoadingNow) {
        return 'Loading the entry agreement. It will appear here in a moment.';
      }
      if (ctx.agreementMissing) return AGREEMENT_MISSING_REASON;
      if (ctx.needsAgreement && !ctx.agreedToEntryAgreement) {
        return ctx.agreementOnBehalf
          ? SIGNED_FORM_UNTICKED_REASON
          : AGREEMENT_UNTICKED_REASON;
      }
      if (ctx.waiversBlockedReason) return ctx.waiversBlockedReason;
      return null;
    case 'confirmation':
      return null;
    default:
      return 'This step is not ready to continue yet.';
  }
}

export interface AgreementGateInput {
  /** The show's registry; blank means there is no agreement question to ask. */
  organization: string | undefined;
  hasAgreement: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isSuccess: boolean;
  isPlaceholderData: boolean;
}

/**
 * What the entry agreement query means for the Payment step. Answered, for THIS registry, is the
 * only state that lets anything through: a paused or failed query is "unavailable" (blocks), and
 * an answered `null` is "no agreement configured", which blocks too (MYK9-3827). Offline, the hook answers from the
 * device copy (MYK9-3137), so this is also the gate a late entry at the table must pass.
 */
export function deriveAgreementGate(input: AgreementGateInput) {
  const applies = !!input.organization;
  const answered = applies && input.isSuccess && !input.isPlaceholderData;
  const required = answered && input.hasAgreement;
  // Order matters: an answer wins, then work in progress, then unknown.
  const loadingNow = applies && !answered && (input.isLoading || input.isFetching);
  const unavailable = applies && !answered && !loadingNow;
  const missing = answered && !input.hasAgreement;
  return { required, loadingNow, unavailable, missing };
}
