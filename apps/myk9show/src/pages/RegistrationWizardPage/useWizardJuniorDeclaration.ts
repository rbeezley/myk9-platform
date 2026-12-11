import type { PaymentMethod } from '@/types/show-registration-types';
import {
  usePaymentMethodResolution,
  type PaymentMethodResolution,
} from '@/components/shows/RegistrationWorkflow/PaymentStep/usePaymentMethodResolution';
import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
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
}: Params) {
  const paymentResolution = usePaymentMethodResolution(showId, selectedPaymentMethod ?? '', {
    staffWorkflow,
    noEntryFeeSet,
    offlineFirst,
  });
  const declaration = useJuniorHandlerDeclaration({
    selectedDogs,
    // MYK9-2931: the declaration is the exhibitor's own; staff charge the junior fee explicitly.
    paymentMethod: staffWorkflow ? '' : paymentResolution.effectivePaymentMethod,
    show,
  });
  return { paymentResolution, ...declaration };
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
