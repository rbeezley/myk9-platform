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
import { PERMISSIONS, UserRole } from '@/types/auth-types';
import { useCanUseDeskPaymentActions } from './useCanUseDeskPaymentActions';
import { useRBAC } from '@/hooks/useRBAC';
import { useRegistrationPermissions } from '@/hooks/useRegistrationPermissions';
import { useClubStripePaymentReadiness } from '@/features/payments/useClubStripeAccount';
import type { Show } from '@/types/show-types';
import type { PaymentMethod } from '@/types/show-registration-types';
import {
  getEffectivePaymentMethod,
  NO_ENTRY_FEE_MESSAGE,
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
  /** Why card is not on offer, or undefined when it is (or the user is staff). */
  cardCheckoutUnavailableReason: string | undefined;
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
   * MYK9-1875: may use the desk payment actions ("Paid by cash or check", "Make free",
   * "Free entry"). Scoped like the server's `v_is_official` in `submit_show_entries`: a
   * secretary appointed at the show's club, a club admin of the show's club (or this show),
   * or a site admin. A global role alone says nothing about THIS show.
   * A secretary appointed to one show only (user_roles.show_id set) is deliberately NOT
   * included: the server refuses `waived` / desk payments from them on both paths
   * (`is_show_secretary` and `is_trial_secretary` require show_id IS NULL).
   */
  canUseDeskPaymentActions: boolean;
  /** MYK9-2520: holds registration:mark_payment (the code PermissionGuard checks). */
  canMarkPayment: boolean;
  /** MYK9-2520: holds registration:override_fees (the code PermissionGuard checks). */
  canOverrideFees: boolean;
  /**
   * MYK9-1931: a selected class has no entry fee set (no show fee, no fee of its own), so
   * it cannot be bought online. Card checkout is withdrawn, with that as the reason.
   */
  noEntryFeeSet: boolean;
  /** The show record this lookup already resolved — reused for fees and the
   *  entry agreement rather than looked up a second time. */
  show: Show | undefined;
}

export function usePaymentMethodResolution(
  showId: string | undefined,
  paymentMethod: PaymentMethod | '',
  /** MYK9-1931: a selected payable class has no entry fee set. */
  noEntryFeeSet = false
): PaymentMethodResolution {
  const { shows = [] } = useShowStore();
  const { isSecretary, isClubAdmin, isSiteAdmin } = useRegistrationPermissions();
  const { userWithRoles } = useAuthContext();
  // On-behalf organizers cannot pay by card: Stripe checkout runs under the
  // logged-in user and stripe-checkout 403s any cart they don't own. They
  // record check/cash/secretary_paid/waived instead.
  const isOnBehalf = isSecretary || isClubAdmin || isSiteAdmin;

  const show = showId ? shows.find(s => s.id === showId) : undefined;
  const canUseDeskPaymentActions = useCanUseDeskPaymentActions(show?.clubId);
  // The same check PermissionGuard makes (useRBAC), so what the screen hides is never kept
  // selected. "Not yet known" (RBAC loading, or the show's club not resolved) is not
  // "denied": a desk method held then (a rehydrated draft already marked paid at the
  // desk) is left alone, because nothing would restore it once the grants arrive.
  const { hasPermission, isLoading: rbacLoading } = useRBAC();
  const deskGrantsKnown = !rbacLoading && !!show?.clubId;
  const canMarkPayment = !rbacLoading && hasPermission(PERMISSIONS.REGISTRATION_MARK_PAYMENT);
  const canOverrideFees = !rbacLoading && hasPermission(PERMISSIONS.REGISTRATION_OVERRIDE_FEES);
  const clubStripeAccountQuery = useClubStripePaymentReadiness(show?.clubId);
  // Zero is never a price (MYK9-1931): checkout refuses a $0 line, so card is not offered.
  const cardCheckoutAvailable =
    !isOnBehalf &&
    !noEntryFeeSet &&
    clubStripeAccountQuery.isSuccess &&
    clubStripeAccountQuery.data === true;
  const accountCheckPending =
    !isOnBehalf &&
    !noEntryFeeSet &&
    (clubStripeAccountQuery.isPending || clubStripeAccountQuery.isFetching);
  const acceptedMethods: AcceptedPaymentMethods = {
    check: show?.acceptCheckPayments ?? true,
    cash: show?.acceptCashPayments ?? true,
  };

  return {
    effectivePaymentMethod: getEffectivePaymentMethod({
      paymentMethod,
      acceptedMethods,
      cardCheckoutAvailable,
      ...(deskGrantsKnown
        ? { deskGrants: { onThisShow: canUseDeskPaymentActions, canMarkPayment, canOverrideFees } }
        : {}),
    }),
    acceptedMethods,
    cardCheckoutAvailable,
    accountCheckPending,
    noEntryFeeSet,
    isOnBehalf,
    // Scoped like every other club-staff gate (utils/roleScopes): a global
    // secretary role says nothing about THIS show's club. Denied while the club
    // is unknown.
    canChargeJuniorFee:
      isSiteAdmin ||
      (isSecretary && hasScopedClubRole(userWithRoles, UserRole.SECRETARY, show?.clubId)),
    canUseDeskPaymentActions,
    canMarkPayment,
    canOverrideFees,
    show,
    cardCheckoutUnavailableReason: isOnBehalf
      ? undefined
      : noEntryFeeSet
        ? NO_ENTRY_FEE_MESSAGE
        : !show?.clubId
          ? withOfferedAlternatives(
              "Online card payment isn't available because this show has no hosting club bank account.",
              acceptedMethods
            )
          : clubStripeAccountQuery.isPending || clubStripeAccountQuery.isFetching
            ? 'Checking online payment availability for this club.'
            : withOfferedAlternatives(
                "Online card payment isn't available for this club.",
                acceptedMethods
              ),
  };
}
