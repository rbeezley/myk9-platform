/**
 * The wizard's single answer to "how is this entry being paid for?".
 *
 * These inputs used to be read inside `PaymentStep`, which derived the effective
 * method privately and only wrote it back to parent state in an effect. Until
 * that effect ran, the entries panel — which reads parent state — quoted
 * "Credit/Debit Card" and a service fee while the controls underneath showed
 * Check (Codex #2210 round 5 P2). Lifting the reads to the page gives the panel
 * and the step the SAME value in the same render.
 *
 * No new data path: the same three hooks PaymentStep already called, moved.
 */

import { useShowStore } from '@/store/showStore';
import { useAuthContext } from '@/hooks/useAuthContext';
import { hasScopedClubRole } from '@/utils/roleScopes';
import { UserRole } from '@/types/auth-types';
import { useCanUseDeskPaymentActions } from './useCanUseDeskPaymentActions';
import { useCanRecordDeskPayment } from './useCanRecordDeskPayment';
import { useRegistrationPermissions } from '@/hooks/useRegistrationPermissions';
import { useClubStripePaymentReadiness } from '@/features/payments/useClubStripeAccount';
import type { Show } from '@/types/show-types';
import type { PaymentMethod } from '@/types/show-registration-types';
import {
  getEffectivePaymentMethod,
  NO_ENTRY_FEE_MESSAGE,
  STAFF_ONLY_PAYMENT_METHODS,
  withOfferedAlternatives,
  type AcceptedPaymentMethods,
} from './utils';

export interface PaymentMethodResolution {
  /** The method actually in force — the card fallback already applied. */
  effectivePaymentMethod: PaymentMethod | '';
  acceptedMethods: AcceptedPaymentMethods;
  cardCheckoutAvailable: boolean;
  /** The club's Stripe readiness is still in flight; a card pick may yet stand. */
  accountCheckPending: boolean;
  /** Why card is not on offer (read only when it is not). */
  cardCheckoutUnavailableReason: string | undefined;
  /**
   * MYK9-2931: the staff wizard may take a card for this entry: the club takes cards, this person
   * may use the desk actions on this show, and there is internet (without it the entry is saved on
   * this device first). The ONE answer the picker, a restored draft and Submit all read.
   */
  staffCardAvailable: boolean;
  /** Why the staff wizard does not offer card (read only when it does not). */
  staffCardUnavailableReason: string | undefined;
  /** Staff entering on an exhibitor's behalf. Also gates the entry agreement. */
  isOnBehalf: boolean;
  /**
   * MYK9-878: may explicitly charge the junior handler fee. Narrower than
   * `isOnBehalf`: the server accepts the override only from a secretary appointed
   * at the show's CLUB (user_roles.show_id NULL; a show-scoped row grants nothing) or a site admin (`is_show_secretary`), so a club
   * admin, or a secretary of some other club, is not offered it.
   */
  canChargeJuniorFee: boolean;
  /**
   * MYK9-1875: may use the desk payment actions ("Secretary Payment", "Group/Club Payment",
   * "Free entry"). Scoped like the server's `v_is_official` in `submit_show_entries`: a
   * secretary appointed at the show's club, a club admin of the show's club (or this show),
   * or a site admin. A global role alone says nothing about THIS show.
   * A secretary appointed to one show only (user_roles.show_id set) is deliberately NOT
   * included: the server refuses `waived` / desk payments from them on both paths
   * (`is_show_secretary` and `is_trial_secretary` require show_id IS NULL).
   */
  canUseDeskPaymentActions: boolean;
  /**
   * MYK9-2520: may this person record money taken at the desk (Paid with the entry,
   * group payment)? Mirrors the server's `private.can_record_show_payment`: a site admin,
   * or a secretary of this show's club. Narrower than `canUseDeskPaymentActions`.
   */
  canRecordDeskPayment: boolean;
  /**
   * MYK9-1931: a selected class has no entry fee set (no show fee, no fee of its own), so
   * it cannot be bought online. Card checkout is withdrawn, with that as the reason.
   */
  noEntryFeeSet: boolean;
  /** The show record this lookup already resolved — reused for fees and the
   *  entry agreement rather than looked up a second time. */
  show: Show | undefined;
}

export interface PaymentMethodResolutionOptions {
  /**
   * The wizard is the staff one (`/secretary/...`), keying in someone else's entry. Required:
   * it is the wizard's mode, never the person's roles, that says whose cart this is.
   */
  staffWorkflow: boolean;
  /** MYK9-1931: a selected payable class has no entry fee set. */
  noEntryFeeSet?: boolean | undefined;
  /** MYK9-3666: no internet, so the staff entry is saved on this device; it takes no card. */
  savesOnDevice?: boolean | undefined;
  /**
   * MYK9-2931: a confirmed read says the owner's entry form already holds money. The card page
   * charges full entry fees, so the rest is taken from the entry form instead.
   */
  formHoldsMoney?: boolean | undefined;
}

export const STAFF_CARD_OFFLINE_REASON =
  'No internet, so a card cannot be taken now. Record a check or cash, or save the entry as not paid yet and take the card from Entry Forms once you are back online.';
export const STAFF_CARD_FORM_HOLDS_MONEY_REASON =
  'This entry form already holds money. Save the entry as not paid yet, then take anything still owed from the entry form.';
export const STAFF_CARD_NOT_PERMITTED_REASON =
  "Only the show's secretary can take a card for someone else's entry.";

export function usePaymentMethodResolution(
  showId: string | undefined,
  paymentMethod: PaymentMethod | '',
  {
    staffWorkflow,
    noEntryFeeSet = false,
    savesOnDevice = false,
    formHoldsMoney = false,
  }: PaymentMethodResolutionOptions
): PaymentMethodResolution {
  const { shows = [] } = useShowStore();
  const { isSecretary, isSiteAdmin } = useRegistrationPermissions();
  const { userWithRoles } = useAuthContext();
  // On-behalf entries are not paid through the cart: Stripe checkout runs under the
  // logged-in user and stripe-checkout 403s any cart they don't own. MYK9-2930: this
  // follows the wizard's mode, not the person's roles. A secretary entering her own dog
  // on the exhibitor page fills her own cart, like anyone else. MYK9-2931: on behalf,
  // a card is taken through a payment link once the entry is saved.
  const isOnBehalf = staffWorkflow;

  const show = showId ? shows.find(s => s.id === showId) : undefined;
  const canUseDeskPaymentActions = useCanUseDeskPaymentActions(show?.clubId);
  // MYK9-2520: who may RECORD money on this show (see the hook for the server predicate).
  const canRecordDeskPayment = useCanRecordDeskPayment(show?.clubId);
  const clubStripeAccountQuery = useClubStripePaymentReadiness(show?.clubId);
  // Zero is never a price (MYK9-1931): checkout refuses a $0 line, so card is not offered.
  // MYK9-2931: staff are offered card too. Their entry is filed under the dog's owner and paid
  // through a payment link for those entries (stripe-payment-link), not through a cart.
  const cardCheckoutAvailable =
    !noEntryFeeSet && clubStripeAccountQuery.isSuccess && clubStripeAccountQuery.data === true;
  // MYK9-3291: a show known to have no hosting club never runs the readiness query, and a disabled
  // query stays `isPending` for good. Counting that as "still checking" held the card pick forever,
  // so the button said "Submit & pay" over a check entry. Only an unknown show or club waits.
  const accountCheckPending =
    !noEntryFeeSet &&
    (!show ||
      (!!show.clubId && (clubStripeAccountQuery.isPending || clubStripeAccountQuery.isFetching)));
  const acceptedMethods: AcceptedPaymentMethods = {
    check: show?.acceptCheckPayments ?? true,
    cash: show?.acceptCashPayments ?? true,
  };

  // MYK9-2931 (agy, PR 5115): the card page opens only after the form's balance is read
  // (`desk_form_due_cents`), which only someone who may record money on this show can read
  // (`can_record_show_payment`). A club admin without the secretary role cannot, so card is
  // not offered to them rather than saving an entry whose card page then never opens.
  const staffCardAvailable =
    staffWorkflow &&
    cardCheckoutAvailable &&
    canRecordDeskPayment &&
    !savesOnDevice &&
    !formHoldsMoney;

  // MYK9-2930: a staff-only method restored from an older draft is not in force on the exhibitor
  // page. The effective method is cleared, PaymentStep writes that back, and Next asks for an
  // exhibitor payment choice (Codex, PR 5111 round 3). MYK9-2931: likewise a staff card the staff
  // wizard cannot take here. It is cleared, never turned into check or cash at the show: that
  // would file a card the exhibitor gave as a promise to pay later. While the club's readiness
  // is still loading, PaymentStep keeps the raw pick so it stands again once card is ready.
  const offeredMethod =
    (!staffWorkflow && paymentMethod && STAFF_ONLY_PAYMENT_METHODS.has(paymentMethod)) ||
    (staffWorkflow && paymentMethod === 'credit_card' && !staffCardAvailable)
      ? ''
      : paymentMethod;

  const cardCheckoutUnavailableReason = noEntryFeeSet
    ? NO_ENTRY_FEE_MESSAGE
    : !show?.clubId
      ? withOfferedAlternatives(
          "Online card payment isn't available because this show has no hosting club bank account.",
          acceptedMethods
        )
      : accountCheckPending
        ? 'Checking online payment availability for this club.'
        : withOfferedAlternatives(
            "Online card payment isn't available for this club.",
            acceptedMethods
          );

  return {
    effectivePaymentMethod: getEffectivePaymentMethod({
      paymentMethod: offeredMethod,
      acceptedMethods,
      cardCheckoutAvailable,
    }),
    acceptedMethods,
    cardCheckoutAvailable,
    accountCheckPending,
    noEntryFeeSet,
    isOnBehalf,
    // Scoped like every other club-staff gate (utils/roleScopes): a global
    // secretary role says nothing about THIS show's club. Denied while the club
    // is unknown.
    // MYK9-2930 (owner decision): the desk controls (junior override, paid at the desk, free
    // entry) belong to the staff wizard. On the exhibitor page a staff member is an exhibitor and
    // sees what every exhibitor sees: card, check, cash and the per-dog junior declaration.
    canChargeJuniorFee:
      staffWorkflow &&
      (isSiteAdmin ||
        (isSecretary && hasScopedClubRole(userWithRoles, UserRole.SECRETARY, show?.clubId))),
    canRecordDeskPayment: staffWorkflow && canRecordDeskPayment,
    canUseDeskPaymentActions: staffWorkflow && canUseDeskPaymentActions,
    show,
    cardCheckoutUnavailableReason,
    staffCardAvailable,
    staffCardUnavailableReason: !staffWorkflow
      ? undefined
      : savesOnDevice
        ? STAFF_CARD_OFFLINE_REASON
        : !cardCheckoutAvailable
          ? cardCheckoutUnavailableReason
          : !canRecordDeskPayment
            ? STAFF_CARD_NOT_PERMITTED_REASON
            : formHoldsMoney
              ? STAFF_CARD_FORM_HOLDS_MONEY_REASON
              : undefined,
  };
}
