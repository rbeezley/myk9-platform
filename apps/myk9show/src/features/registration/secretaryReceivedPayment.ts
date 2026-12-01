import type { LedgerMethod } from '@/features/payments/showPaymentLedger';
import type { PaymentDetails, PaymentMethod } from '@/types/show-registration-types';
import { DESK_PAYMENT_NOT_ALLOWED_MESSAGE, PlainEntryError } from './entrySubmitErrorCopy';

export const RECEIVED_METHOD_REQUIRED_MESSAGE =
  'Choose whether the payment was received as cash or check.';

/**
 * MYK9-677: for "Secretary Payment (Already Received)", the cash/check method
 * the secretary chose, or `null` for any other payment method.
 */
export function secretaryReceivedMethod(
  paymentMethod: PaymentMethod | undefined,
  paymentDetails: PaymentDetails | undefined
): LedgerMethod | null {
  if (paymentMethod !== 'secretary_paid') return null;
  return paymentDetails?.receivedMethod ?? null;
}

/**
 * Money received with no method named is refused BEFORE anything is written:
 * the ledger has no row for an unnamed channel, and a $0 entry needs none.
 */
export function assertReceivedMethodChosen(
  paymentMethod: PaymentMethod | undefined,
  paymentDetails: PaymentDetails | undefined,
  totalDollars: number
): void {
  if (
    paymentMethod === 'secretary_paid' &&
    totalDollars > 0 &&
    !secretaryReceivedMethod(paymentMethod, paymentDetails)
  ) {
    throw new PlainEntryError(RECEIVED_METHOD_REQUIRED_MESSAGE);
  }
}

/**
 * MYK9-2656: a paid-at-desk method held from a resumed draft is refused BEFORE
 * anything is written when the caller may not record money (the same predicate
 * the wizard hides those choices with). The held method is never cleared or
 * rewritten; the server's own refusal stays as the backstop. `undefined` means
 * the caller did not say, so only the server decides.
 */
export function assertMayRecordDeskPayment(
  paymentMethod: PaymentMethod | undefined,
  totalDollars: number,
  canRecordDeskPayment: boolean | undefined
): void {
  if (
    canRecordDeskPayment === false &&
    totalDollars > 0 &&
    (paymentMethod === 'secretary_paid' || paymentMethod === 'group_payment')
  ) {
    throw new PlainEntryError(DESK_PAYMENT_NOT_ALLOWED_MESSAGE);
  }
}
