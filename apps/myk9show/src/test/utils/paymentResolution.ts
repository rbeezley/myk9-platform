/**
 * A `PaymentMethodResolution` for tests that render `PaymentStep` or
 * `WorkflowStepContent` directly.
 *
 * The real value is produced by `usePaymentMethodResolution`, which the PAGE
 * owns so the entries panel and the payment controls read one derivation. Tests
 * that mount those components outside the page still have to supply it; this is
 * the neutral default (card available, show takes check and cash), overridable
 * per test; pass `paymentMethod` and the effective method is derived by the real
 * `getEffectivePaymentMethod` rather than stated independently. A test that cares how the fallback is DERIVED should call the hook
 * or `getEffectivePaymentMethod` rather than hand-building a value here.
 */

import type { PaymentMethodResolution } from '@/components/shows/RegistrationWorkflow/PaymentStep/usePaymentMethodResolution';
import { getEffectivePaymentMethod } from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import type { PaymentMethod } from '@/types/show-registration-types';
import type { Show } from '@/types/show-types';
import type { GuardShow } from '@/components/rbac/showStaffPermissions';

/** The show a test's staff permissions are checked against (MYK9-2634). */
export const TEST_GUARD_SHOW: GuardShow = { id: 'show-under-test', clubId: 'club-under-test' };

export function makePaymentResolution(
  overrides: Partial<PaymentMethodResolution> & { paymentMethod?: PaymentMethod | '' } = {}
): PaymentMethodResolution {
  const { paymentMethod = '', ...rest } = overrides;
  const acceptedMethods = rest.acceptedMethods ?? { check: true, cash: true };
  const cardCheckoutAvailable = rest.cardCheckoutAvailable ?? true;
  return {
    // Derived by the REAL rule, so a fixture can never assert a pairing the
    // production derivation would not produce.
    effectivePaymentMethod: getEffectivePaymentMethod({
      paymentMethod,
      acceptedMethods,
      cardCheckoutAvailable,
    }),
    acceptedMethods,
    cardCheckoutAvailable,
    accountCheckPending: false,
    cardCheckoutUnavailableReason: undefined,
    staffCardAvailable: false,
    staffCardUnavailableReason: undefined,
    isOnBehalf: false,
    canChargeJuniorFee: false,
    canUseDeskPaymentActions: false,
    canRecordDeskPayment: false,
    noEntryFeeSet: false,
    // A show is always resolved when staff controls render; its id and club are
    // what every staff permission is checked against (MYK9-2634).
    show: TEST_GUARD_SHOW as Show,
    ...rest,
  };
}
