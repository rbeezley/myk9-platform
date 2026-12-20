import type { PaymentMethod } from '@/types/show-registration-types';
import {
  usePaymentMethodResolution,
  type PaymentMethodResolution,
} from '@/components/shows/RegistrationWorkflow/PaymentStep/usePaymentMethodResolution';
import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import { useMemo } from 'react';
import { parseJuniorHandlerFee } from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import { useJuniorHandlerDeclaration } from './useJuniorHandlerDeclaration';

interface Params {
  showId: string;
  selectedDogs: readonly string[];
  /** The RAW selection in wizard state; the effective method is derived here. */
  selectedPaymentMethod: PaymentMethod | undefined;
  show: { juniorHandlerFee?: string | undefined; organization?: string | undefined } | undefined;
  /** MYK9-1931: a selected payable class has no entry fee set; card is withdrawn. */
  noEntryFeeSet?: boolean | undefined;
  /** MYK9-2930: the staff wizard (someone else's entry), from the wizard's mode. */
  staffWorkflow: boolean;
  /** MYK9-2931: the show-desk late entry (saved on this device first); it takes no card. */
  offlineFirst?: boolean | undefined;
  /** MYK9-878: the staff "charge junior handler fee" tick, which submit applies to every entry. */
  staffChargesJuniorFee?: boolean | undefined;
  /** MYK9-2931: a confirmed read says the owner's entry form already holds money. */
  formHoldsMoney?: boolean | undefined;
}

/**
 * The wizard's single payment-method derivation plus the junior declarations that
 * depend on it (MYK9-879).
 *
 * Declarations are offered and priced from the EFFECTIVE method
 * (`paymentResolution.effectivePaymentMethod`, the card fallback applied), the same
 * value PaymentStep and the entries panel use, never the raw selection. A restored
 * draft that picked card while the club's Stripe readiness is still pending is
 * paying by check or cash for the moment: nothing is offered or discounted, and the
 * ticks are kept so they apply again, unchanged, when card checkout becomes ready.
 */
export function useWizardJuniorDeclaration({
  showId,
  selectedDogs,
  selectedPaymentMethod,
  show,
  noEntryFeeSet = false,
  staffWorkflow,
  offlineFirst = false,
  staffChargesJuniorFee = false,
  formHoldsMoney = false,
}: Params) {
  const paymentResolution = usePaymentMethodResolution(showId, selectedPaymentMethod ?? '', {
    staffWorkflow,
    noEntryFeeSet,
    offlineFirst,
    formHoldsMoney,
  });
  const declaration = useJuniorHandlerDeclaration({
    selectedDogs,
    // MYK9-2931: the declaration is the exhibitor's own; staff charge the junior fee explicitly.
    paymentMethod: staffWorkflow ? '' : paymentResolution.effectivePaymentMethod,
    show,
  });
  // MYK9-2931/2934: in the staff wizard the junior fee is the secretary's explicit override, and
  // submit prices every selected dog with it (submitShowRegistration's chargeJuniorFee). The
  // preview reads the same set, so the panel and the card total quote what Stripe will charge.
  const staffJuniorDogIds = useMemo<ReadonlySet<string> | null>(
    () =>
      staffWorkflow
        ? new Set(
            staffChargesJuniorFee &&
              paymentResolution.canChargeJuniorFee &&
              parseJuniorHandlerFee(show) !== null
              ? selectedDogs
              : []
          )
        : null,
    [staffWorkflow, staffChargesJuniorFee, paymentResolution.canChargeJuniorFee, show, selectedDogs]
  );
  return {
    paymentResolution,
    ...declaration,
    juniorHandlerDogIds: staffJuniorDogIds ?? declaration.juniorHandlerDogIds,
  };
}

/** The wizard's mode as the payment derivation reads it (MYK9-2930, MYK9-2931). */
export function wizardPaymentMode(
  workflowMode: WorkflowMode,
  isLateEntryMode: boolean
): Pick<Params, 'staffWorkflow' | 'offlineFirst'> {
  const staffWorkflow = workflowMode !== 'exhibitor';
  return { staffWorkflow, offlineFirst: staffWorkflow && isLateEntryMode };
}

/**
 * Whether Submit has a payment method to file. MYK9-2931: the staff wizard reads the method in
 * force, so a card it cannot take here (restored from a draft, or the club's readiness still
 * loading) leaves Submit off instead of being refused after the press. The exhibitor page keeps
 * reading its raw pick: a card pick there falls back to check or cash on its own.
 */
export function hasPaymentMethodInForce(
  selected: PaymentMethod | undefined,
  resolution: Pick<PaymentMethodResolution, 'isOnBehalf' | 'effectivePaymentMethod'>
): boolean {
  return resolution.isOnBehalf ? !!resolution.effectivePaymentMethod : !!selected;
}

/**
 * MYK9-3291: on the exhibitor page a card pick stands while the club's card check is in flight,
 * and the choices show check or cash meanwhile. Submit waits until the two agree, so it never
 * files a card the club may not take, nor a check the exhibitor did not pick.
 */
export function isPaymentMethodSettling(
  selected: PaymentMethod | undefined,
  resolution: Pick<PaymentMethodResolution, 'isOnBehalf' | 'accountCheckPending'>
): boolean {
  return !resolution.isOnBehalf && resolution.accountCheckPending && selected === 'credit_card';
}
