import type {
  ClassSelectionData,
  FullClassChoice,
  PaymentMethod,
} from '@/types/show-registration-types';
import type { FeeCalculationResult, FeeBreakdownItem } from './types';
import { getDogDisplayName } from '@/types/dog-types';
import { isDayOfShowEntry, type DayOfShowEntryContext } from '@/features/_shared/isDayOfShowEntry';
import { isEarlyDiscountOver } from '@/features/_shared/earlyDiscountPrice';

/**
 * Minimal subset of Dog used by fee calculation.
 * Keeps this module decoupled from the full Dog type.
 */
interface DogLike {
  id: string;
  callName?: string | undefined;
  name: string;
}

/**
 * Minimal subset of ClassData used by fee calculation.
 */
interface ClassLike {
  id: string;
  className?: string | undefined;
  entryFee?: number | undefined;
}

type NonPayableClassIds = ReadonlySet<string>;

/**
 * Minimal subset of Show used by fee calculation.
 */
export interface ShowFeeInfo {
  preEntryFee: string;
  dayOfShowFee?: string | undefined;
  startDate: string;
  /** `shows.entry_close_date`. The pre-entry deadline; absent on older callers. */
  entryCloseDate?: string | undefined;
  /** IANA zone of the show's first trial, so "today" matches the server guard. */
  entryWindowTimezone?: string | undefined;
  /** `shows.junior_handler_fee`. Blank, 0 or unparseable = no junior tier. */
  juniorHandlerFee?: string | undefined;
  /**
   * `shows.early_discount_ends_on` (MYK9-3098): the last day of the early-entry discount.
   * From the next day a new entry pays the day-of price (when it is above the pre-entry fee).
   */
  earlyDiscountEndsOn?: string | null | undefined;
}

/**
 * The show's junior handler fee as a number, or null when there is no junior
 * tier. Zero means "no tier", the same convention as the day-of fee and the
 * server (`private.price_entry_fee`).
 */
export function parseJuniorHandlerFee(show: Pick<ShowFeeInfo, 'juniorHandlerFee'> | undefined) {
  const fee = parseFloat((show?.juniorHandlerFee ?? '').replace(/[$,]/g, ''));
  return Number.isFinite(fee) && fee > 0 ? fee : null;
}

/**
 * Whether the exhibitor can declare the handler is a junior at card checkout
 * (MYK9-879): the show has a junior tier and is not ASCA (the setting is hidden
 * there, since ASCA junior status cannot be derived). The same rule the control
 * uses to show itself, so what is offered is what the server will honor.
 */
export function canDeclareJuniorHandler(
  show: (Pick<ShowFeeInfo, 'juniorHandlerFee'> & { organization?: string | undefined }) | undefined
): boolean {
  return show?.organization !== 'ASCA' && parseJuniorHandlerFee(show) !== null;
}

/** Adapt the wizard's fee inputs to the shared day-of-show rule. */
export function showDayOfShowContext(show: ShowFeeInfo): DayOfShowEntryContext {
  return {
    startDate: show.startDate,
    entryCloseDate: show.entryCloseDate,
    timeZone: show.entryWindowTimezone,
  };
}

/** Default entry fee when neither show nor class has a fee set. */
const DEFAULT_ENTRY_FEE = 25;

/**
 * Determine the entry fee for a class. The same rule as `private.price_entry_fee`
 * (MYK9-1931; the shared cases in supabase/tests/myk9_1931_class_fee_wins_test.sql
 * run through both).
 *
 * Priority:
 * 1. The class's own fee, when it is set and above 0. On the day-of price the show's
 *    day-of surcharge (day-of fee minus pre-entry fee, when above it) is added.
 * 2. Otherwise the show's fee tier based on date (pre-entry vs day-of-show). The day-of
 *    price applies to a day-of entry, and to any entry once the club's early-entry
 *    discount has ended (MYK9-3098, `isEarlyDiscountOver`).
 * 3. Otherwise $0 when the show is known: no show fee and no class fee of its own
 *    is free, exactly as the server's COALESCE(..., 0) prices it.
 * 4. With no show at all: the class fee as given (0 stays 0), else DEFAULT_ENTRY_FEE ($25).
 *
 * A class fee of 0 or none means "charge the show's fee": zero is never a price.
 */
export function getShowEntryFee(
  show: ShowFeeInfo | undefined,
  classEntryFee?: number | undefined,
  // A judgement the caller already made and records with the entry. A batch
  // passes it so the fee cannot be re-decided on a clock that has crossed
  // midnight since (MYK9-749). Omitted, the fee decides for itself.
  isDayOfShow?: boolean,
  // MYK9-878: the secretary's explicit "charge junior handler fee" choice, the
  // only way the junior fee is charged. Never derived from age or ownership.
  chargeJuniorFee?: boolean
): number {
  const normalFee = getNormalEntryFee(show, classEntryFee, isDayOfShow);
  const juniorFee = chargeJuniorFee ? parseJuniorHandlerFee(show) : null;
  // The same rule as `private.price_entry_fee`: LEAST(junior fee, normal fee), so a
  // junior tier above the regular fee never quotes more than the regular fee.
  return juniorFee !== null ? Math.min(juniorFee, normalFee) : normalFee;
}

function getNormalEntryFee(
  show: ShowFeeInfo | undefined,
  classEntryFee: number | undefined,
  isDayOfShow: boolean | undefined
): number {
  const ownFee =
    classEntryFee !== undefined && Number.isFinite(classEntryFee) && classEntryFee > 0
      ? classEntryFee
      : null;

  // Show-level fee with date-based tier
  if (show) {
    // ONE rule, shared with `entries.is_day_of_show` (MYK9-642). The app used to
    // decide "this is a day-of-show entry" here and never record it, so a
    // mail-in taken after entries closed was charged the day-of fee and then
    // certified to the registry as a pre-entry. Both judgements now come from
    // `isDayOfShowEntry`, which the server restates in `submit_show_entries`.
    const dayOfShow = isDayOfShow ?? isDayOfShowEntry(showDayOfShowContext(show));
    const dayFee = show.dayOfShowFee ? parseFloat(show.dayOfShowFee.replace(/[$,]/g, '')) : NaN;
    const parsedPre = parseFloat(show.preEntryFee.replace(/[$,]/g, ''));
    const preFee = !isNaN(parsedPre) && parsedPre >= 0 ? parsedPre : null;
    // MYK9-3098: once the club's early-entry discount has ended, a new entry pays the day-of
    // price. Only the price: `dayOfShow` (the registry bucket the caller records) is unchanged.
    const discountOver = isEarlyDiscountOver(
      { earlyDiscountEndsOn: show.earlyDiscountEndsOn, timeZone: show.entryWindowTimezone },
      preFee,
      isNaN(dayFee) ? null : dayFee
    );
    // Zero means "no day-of tier", NOT "free". Leaving Day-of-Show Fee blank in
    // the creation wizard persists "0.00" rather than NULL, so there is nothing
    // else to distinguish "unset" from "deliberately free" -- and a day-of tier
    // exists to charge more, never less than nothing. Accepting 0 here overrode
    // the pre-entry fee for every entry taken from the show's start date onward
    // and stored it `payment_status: paid`, so no downstream check ever flagged
    // the missing money. Any positive amount still wins, even below pre-entry.
    const dayOfTier = (dayOfShow || discountOver) && !isNaN(dayFee) && dayFee > 0;

    // MYK9-1931: a class's own fee wins. A day-of entry adds the show's surcharge.
    if (ownFee !== null) {
      const surcharge = dayOfTier && preFee !== null && dayFee > preFee ? dayFee - preFee : 0;
      return Math.round((ownFee + surcharge) * 100) / 100;
    }
    if (dayOfTier) return dayFee;
    if (preFee !== null) return preFee;
    // The server's COALESCE(..., 0): no show fee and no class fee of its own is $0.
    return 0;
  }

  if (ownFee !== null) return ownFee;
  // Class-level fee as fallback. Use ?? so an explicit 0 is respected
  // (a legitimately free class should not silently fall back to $25).
  return classEntryFee ?? DEFAULT_ENTRY_FEE;
}

/** MYK9-1931: the same words checkout refuses a $0 line with (cartItemPricing.ts). */
export const NO_ENTRY_FEE_MESSAGE =
  "This class has no entry fee set yet. Ask the show's secretary.";

/**
 * MYK9-1931, owner rule "zero is never a price": true when the class's normal price is $0,
 * the same test stripe-checkout refuses a line on (`findUnpricedLines`, price <= 0). That is
 * a show with no pre-entry fee or a stored $0 one, no day-of tier that applies (a day-of fee
 * of 0 is none) and no fee of the class's own. Such an entry cannot be bought online. The
 * shared pricing matrix (supabase/tests/myk9_1931_class_fee_wins_test.sql) pins it: a row is
 * unpriced exactly when the server prices it at 0.
 */
export function hasNoEntryFeeSet(
  show: ShowFeeInfo,
  classEntryFee: number | undefined,
  isDayOfShow?: boolean
): boolean {
  return getNormalEntryFee(show, classEntryFee, isDayOfShow) <= 0;
}

/** MYK9-3666: a class staff put on the waitlist is no entry yet, so it has nothing to pay. */
export const isPayableLine = (line: { fullClassChoice?: FullClassChoice | undefined }): boolean =>
  line.fullClassChoice !== 'waitlist';

/** The selected payable classes (wait-list requests excluded) that have no entry fee set. */
export function findNoEntryFeeClassIds(
  selectedDogs: readonly string[],
  classSelections: readonly ClassSelectionData[],
  classes: readonly ClassLike[],
  show: ShowFeeInfo,
  nonPayableClassIds: NonPayableClassIds = new Set()
): Set<string> {
  const selected = new Set(selectedDogs);
  const ids = new Set<string>();
  for (const selection of classSelections) {
    if (!selected.has(selection.dogId)) continue;
    for (const line of selection.selectedClasses) {
      const { classId } = line;
      if (!isPayableLine(line)) continue;
      if (nonPayableClassIds.has(classId)) continue;
      const classData = classes.find(c => c.id === classId);
      if (hasNoEntryFeeSet(show, classData?.entryFee)) ids.add(classId);
    }
  }
  return ids;
}

/**
 * Calculate the total fees, discounts, and per-dog breakdown for a registration.
 * When show info is provided, uses show-level fee tiers (pre-entry vs day-of-show)
 * based on current date. Falls back to class-level entryFee otherwise.
 */
export function calculateTotalFees(
  selectedDogs: string[],
  classSelections: ClassSelectionData[],
  dogs: DogLike[],
  classes: ClassLike[],
  show?: ShowFeeInfo,
  nonPayableClassIds: NonPayableClassIds = new Set(),
  // MYK9-879: dogs whose handler the exhibitor declared a junior. One declaration
  // per dog covers every class that dog is entered in, the same grain the cart
  // and checkout use, so this preview is the amount checkout charges.
  juniorHandlerDogIds: ReadonlySet<string> = new Set(),
  // MYK9-3891: this entry's own lines crowded out by its other lines, as `${dogId}:${classId}`.
  // A wait-list request for this dog only; another dog may be entered in the same class.
  waitlistLineKeys: ReadonlySet<string> = new Set()
): FeeCalculationResult {
  let subtotal = 0;
  const breakdown: FeeBreakdownItem[] = [];

  selectedDogs.forEach(dogId => {
    const dog = dogs.find(d => d.id === dogId);
    const dogSelections = classSelections.find(s => s.dogId === dogId);

    if (dog && dogSelections) {
      const dogClasses = dogSelections.selectedClasses.map(sc => {
        const classData = classes.find(c => c.id === sc.classId);
        const waitlistChosen = !isPayableLine(sc);
        const queuedBehindOwnEntry = waitlistLineKeys.has(`${dogId}:${sc.classId}`);
        const isWaitlist =
          nonPayableClassIds.has(sc.classId) || waitlistChosen || queuedBehindOwnEntry;
        return {
          classId: sc.classId,
          className: classData?.className || 'Unknown Class',
          fee: isWaitlist
            ? 0
            : getShowEntryFee(show, classData?.entryFee, undefined, juniorHandlerDogIds.has(dogId)),
          ...(isWaitlist ? { isWaitlist: true } : {}),
          ...(waitlistChosen ? { waitlistChosen } : {}),
          ...(queuedBehindOwnEntry ? { queuedBehindOwnEntry } : {}),
        };
      });

      const dogSubtotal = dogClasses.reduce((sum, c) => sum + c.fee, 0);
      subtotal += dogSubtotal;

      breakdown.push({
        dogId,
        dogName: getDogDisplayName(dog),
        classes: dogClasses,
        subtotal: dogSubtotal,
      });
    }
  });

  // Keep the result shape ready for server-honoured discounts, but do not
  // promise a discount that the checkout path does not apply. Nothing on the
  // money path has ever applied one: the cart, registrationCartCheckout and
  // every edge function charge the full entry fee per line. See MYK9-265.
  const discounts: FeeCalculationResult['discounts'] = [];
  const total = subtotal;

  return {
    subtotal,
    discounts,
    taxes: 0,
    total,
    breakdown,
  };
}

/** Supported card brand identifiers. */
export type CardBrand = 'visa' | 'mastercard' | 'amex' | 'discover' | 'unknown';

/**
 * Detect card brand from the card number prefix.
 *
 * Uses IIN (Issuer Identification Number) ranges:
 * - Visa: starts with 4
 * - Mastercard: starts with 51-55 or 2221-2720
 * - Amex: starts with 34 or 37
 * - Discover: starts with 6011, 644-649, or 65
 */
export function detectCardBrand(cardNumber: string): CardBrand {
  const digits = cardNumber.replace(/\s/g, '');
  if (!digits) return 'unknown';

  if (/^4/.test(digits)) return 'visa';
  if (/^5[1-5]/.test(digits) || /^2[2-7][0-9]{2}/.test(digits)) return 'mastercard';
  if (/^3[47]/.test(digits)) return 'amex';
  if (/^6(?:011|5|4[4-9])/.test(digits)) return 'discover';

  return 'unknown';
}

/**
 * Format a credit card number with spaces every 4 digits.
 */
export function formatCardNumber(value: string): string {
  return value.replace(/\s/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
}

/**
 * Format an expiry date as MM/YY.
 */
export function formatExpiryDate(value: string): string {
  return value.replace(/\D/g, '').replace(/(\d{2})(\d)/, '$1/$2');
}

/**
 * Strip non-digit characters from a string (used for CVV).
 */
export function stripNonDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/**
 * Get a human-readable label for a payment method code.
 */
export function getPaymentMethodLabel(method: string): string {
  switch (method) {
    case 'credit_card':
      return 'Credit/Debit Card';
    case 'check':
      return 'Check (pay at show)';
    case 'cash':
      return 'Cash (pay at show)';
    case 'secretary_paid':
      return 'Payment received';
    case 'group_payment':
      return 'Group Payment';
    case 'form_money':
      return 'Money on this form';
    case 'waived':
      return 'Free entry';
    default:
      return method;
  }
}

/** What the show will take, as PaymentStep resolves it from the show record. */
export interface AcceptedPaymentMethods {
  check: boolean;
  cash: boolean;
}

/**
 * Finishes the "card is not available" message with only the methods this show offers.
 * Reads the same `AcceptedPaymentMethods` the selector uses to show or hide check and
 * cash, so the message and the choices cannot disagree.
 */
export function withOfferedAlternatives(
  reason: string,
  acceptedMethods: AcceptedPaymentMethods
): string {
  if (acceptedMethods.check && acceptedMethods.cash)
    return `${reason} Choose check or cash instead.`;
  if (acceptedMethods.check) return `${reason} Choose check instead.`;
  if (acceptedMethods.cash) return `${reason} Choose cash instead.`;
  return `${reason} Payment isn't available for this show right now. Please contact the show secretary.`;
}

export interface EffectivePaymentMethodInput {
  /** What the wizard currently holds in parent state. */
  paymentMethod: PaymentMethod | '';
  acceptedMethods: AcceptedPaymentMethods;
  /**
   * Whether an online card payment can actually be taken right now. False both
   * while the club's Stripe readiness is still being checked and when it
   * resolves negative — the fallback is the same either way — and always false
   * for on-behalf organizers, whose cart stripe-checkout would 403.
   */
  cardCheckoutAvailable: boolean;
}

/**
 * The payment method that is actually in force.
 *
 * A card selection that cannot be charged falls back to whatever the show will
 * take at the show. This is the ONE derivation: PaymentStep used to compute it
 * privately and only write it back to parent state in an effect, so until that
 * effect ran the entries panel quoted "Credit/Debit Card" and a service fee
 * while the controls below showed Check — two answers to "how am I paying?" on
 * the screen where the money is quoted (Codex #2210 round 5 P2).
 *
 * Only `credit_card` is ever rewritten: every other method is either already
 * payable at the show or staff-recorded.
 */
/**
 * MYK9-2930: methods only the staff wizard offers (money taken at the desk, a group payment, the
 * form's own money, a free entry). On the exhibitor page they are never in force, even when an
 * older draft restored one.
 */
export const STAFF_ONLY_PAYMENT_METHODS: ReadonlySet<PaymentMethod> = new Set<PaymentMethod>([
  'secretary_paid',
  'group_payment',
  'form_money',
  'waived',
]);

export function getEffectivePaymentMethod({
  paymentMethod,
  acceptedMethods,
  cardCheckoutAvailable,
}: EffectivePaymentMethodInput): PaymentMethod | '' {
  if (cardCheckoutAvailable || paymentMethod !== 'credit_card') return paymentMethod;
  if (acceptedMethods.check) return 'check';
  if (acceptedMethods.cash) return 'cash';
  return '';
}
