import type { ClassSelectionData } from '@/types/show-registration-types';
import type { PaymentMethodResolution } from './usePaymentMethodResolution';
import type { JuniorHandlerDeclaration } from './JuniorHandlerDeclaration';
import type { PaymentMethod, PaymentDetails } from '@/types/show-registration-types';
import type { GuardShow } from '@/components/rbac/showStaffPermissions';
import type { WizardClubWaivers } from '@/features/waivers/useWizardClubWaivers';
import type { WizardFollowClub } from '@/features/club-follows/useWizardFollowClub';

/** Props for the top-level PaymentStep component. */
/** The agreement checkbox row, so the disabled Submit can link to it (MYK9-3887). */
export const ENTRY_AGREEMENT_ROW_ID = 'entry-agreement-row';
/** A footer control that sends the reader into the step closes the phone list first. */
export const CLOSES_ENTRY_DETAILS_ATTR = 'data-closes-entry-details';

export interface PaymentStepProps {
  selectedDogs: string[];
  /** MYK9-3828: which classes are picked, so a UKC Master/Elite dog is asked for its alert. */
  classSelections?: ClassSelectionData[] | undefined;
  paymentMethod: PaymentMethod | '';
  onPaymentMethodChange: (method: PaymentMethod) => void;
  /** Clears an invalid preselected method when no payment method remains available. */
  onPaymentMethodClear?: (() => void) | undefined;
  /** Fired whenever any payment-detail field changes (check number, date, reference, notes). */
  onPaymentDetailsChange?: ((details: PaymentDetails) => void) | undefined;
  /** Reads the wizard's retained payment details (MYK9-878): what a remounted step shows. */
  getPaymentDetails?: (() => PaymentDetails) | undefined;
  showId?: string | undefined;
  registrationId?: string | undefined;
  /** Callback when the entry agreement checkbox is toggled. */
  onAgreementChange?: ((agreed: boolean) => void) | undefined;
  /** Current state of the entry agreement checkbox. */
  agreedToEntryAgreement?: boolean | undefined;
  /** MYK9-3064: the club waivers the exhibitor accepts here (her own entry only). */
  clubWaivers?: WizardClubWaivers | undefined;
  /** MYK9-3111: the pre-ticked "Follow this club" box. */
  followClub?: WizardFollowClub | undefined;
  /**
   * MYK9-2020: a secretary or club staff member keying in someone else's entry
   * (workflow mode is not `exhibitor`). Shows `StaffPaymentChoices` in place of
   * the exhibitor's Payment Method list and the desk shortcuts card.
   */
  staffWorkflow?: boolean | undefined;
  /**
   * MYK9-2149 (inform only): money the exhibitor's form already holds, from a read the PAGE
   * confirmed this visit, or null. Shown as a banner; it never changes a choice or Submit.
   */
  formHeldCents?: number | null | undefined;
  /**
   * Payment-method resolution, owned by the PAGE so the entries panel and these
   * controls read the same effective method in the same render
   * (`usePaymentMethodResolution`). PaymentStep must not re-derive it.
   */
  paymentResolution: PaymentMethodResolution;
  /** False while the selected classes' capacity is loading or failed. */
  capacityReady?: boolean | undefined;
  /** Availability query error, when capacityReady is false because of a failure. */
  capacityError?: string | null | undefined;
  /** Availability could not be read at all, as opposed to still loading. */
  capacityUnavailable?: boolean | undefined;
  /** Re-run the availability check from the unavailable state. */
  onRetryAvailability?: (() => void) | undefined;
  /** Selected classes that are full but accept a wait-list request. */
  waitlistClassIds?: ReadonlySet<string> | undefined;
  /** Selected classes that are full and cannot accept a wait-list request. */
  blockedClassIds?: ReadonlySet<string> | undefined;
  /** MYK9-3891: this entry's lines that its other lines crowd out, one sentence each. */
  ownEntryCrowdingNotices?: readonly CrowdedLineNotice[] | undefined;
  /**
   * MYK9-2685: the exhibitor's selection is wait-list requests only. Nothing is
   * due and the submit needs no payment method, so no method is asked for.
   */
  waitlistOnly?: boolean | undefined;
  /** MYK9-3045: a random-draw show; nothing is due until the draw is run. */
  drawEntry?: boolean | undefined;
  /**
   * MYK9-879: the exhibitor's per-dog junior-handler declarations, owned by the
   * page so the entries panel prices the same set. Omitted = no control.
   */
  juniorDeclaration?: JuniorHandlerDeclaration | undefined;
}

/** MYK9-3891: one crowded line's sentence; a `blocked` line must be removed before Submit. */
export interface CrowdedLineNotice {
  lineKey: string;
  text: string;
  blocked: boolean;
}

/** A single class entry within a dog's fee breakdown. */
export interface FeeBreakdownClass {
  classId: string;
  className: string;
  fee: number;
  /** True when the selected class is a wait-list or draw request, not a payable entry. */
  isWaitlist?: boolean | undefined;
  /** True when staff put this line on the waitlist (MYK9-3666). Never set for a draw request. */
  waitlistChosen?: boolean | undefined;
  /** MYK9-3891: this dog's line is a wait-list request because this entry's other lines take the spots. */
  queuedBehindOwnEntry?: boolean | undefined;
}

/** A single dog's fee breakdown. */
export interface FeeBreakdownItem {
  dogId: string;
  dogName: string;
  classes: FeeBreakdownClass[];
  subtotal: number;
}

/** A discount applied to the registration. */
export interface FeeDiscount {
  type: string;
  amount: number;
  description: string;
}

/** The result of the fee calculation. */
export interface FeeCalculationResult {
  subtotal: number;
  discounts: FeeDiscount[];
  taxes: number;
  total: number;
  breakdown: FeeBreakdownItem[];
}

/** Props for the PaymentMethodSelector sub-component. */
export interface PaymentMethodSelectorProps {
  paymentMethod: PaymentMethod | '';
  /** The show's hosting club, named as the check payee when known. */
  hostingClubName?: string | undefined;
  onPaymentMethodChange: (method: PaymentMethod) => void;
  /** Fired whenever any payment-detail field changes (check number, date, reference, notes). */
  onPaymentDetailsChange?: ((details: PaymentDetails) => void) | undefined;
  /**
   * Reads the payment details the wizard already holds. The selector seeds its fields
   * from them on mount (a function, so no ref is read during render), so going back and returning shows the same values submit will
   * send (MYK9-878: a retained junior-fee choice must not read as unchecked).
   */
  getInitialDetails?: (() => PaymentDetails | undefined) | undefined;
  /** Which at-show payment methods are enabled for this show. Defaults to all enabled. */
  acceptedMethods?: { check: boolean; cash: boolean } | undefined;
  /**
   * Whether online card checkout is offered. Defaults to true. Card checkout
   * routes through Stripe-hosted checkout under the LOGGED-IN user's account,
   * and stripe-checkout rejects any cart whose exhibitor isn't the caller — so
   * it only works for an exhibitor paying their OWN entries. On-behalf modes
   * (secretary/club admin/site admin) must use check/cash/secretary_paid/waived.
   */
  allowCardCheckout?: boolean | undefined;
  /** Plain-English reason shown when card checkout is unavailable. */
  cardCheckoutUnavailableReason?: string | undefined;
  /**
   * MYK9-878: the show's junior handler fee (dollars) when the caller may charge it
   * explicitly (show secretary / site admin) and the show has a junior tier; null
   * or omitted hides the choice.
   */
  juniorFee?: number | null | undefined;
  /**
   * MYK9-1875: offer "Free entry" only to staff of THIS show (the server accepts `waived`
   * only from them). Defaults to false, so a caller that forgets it hides the option.
   */
  allowFreeEntry?: boolean | undefined;
  /**
   * MYK9-2520: offer the paid-at-desk choices only to officials of THIS show's club
   * (a code held at another club records nothing here). Defaults to false.
   */
  allowDeskPayment?: boolean | undefined;
  /**
   * MYK9-2634: the show this entry is for. Every staff permission below is checked
   * against it (held in its club or on it), so a code from another club shows nothing.
   */
  show?: GuardShow | undefined;
}

/** Shared payment messaging for the wizard's Stripe handoff. */
export const PAYMENT_MESSAGES = {
  CARD_CHECKOUT_REDIRECT:
    "You'll be taken to our secure checkout to complete payment. Then the show secretary reviews your entries.",
} as const;

/** Props for the EntryAgreementSection sub-component. */
export interface EntryAgreementSectionProps {
  organization: string;
  agreed: boolean;
  onAgree: (agreed: boolean) => void;
  /** True when a secretary/admin is entering on behalf of an exhibitor. */
  isOnBehalf?: boolean;
}

/**
 * Placeholder shown in the money column while class availability is not a
 * number yet. "Not confirmed" and "Checking availability" describe genuinely
 * different situations — a check that failed versus one still running — and
 * printing the wrong one puts the summary at odds with the alert above it.
 */
export function availabilityPlaceholder(unavailable: boolean | undefined): string {
  return unavailable ? 'Not confirmed' : 'Checking availability';
}
