import type { LedgerMethod } from '@/features/payments/showPaymentLedger';
import type { PaymentDetails, PaymentMethod } from '@/types/show-registration-types';
import {
  DESK_PAYMENT_NOT_ALLOWED_MESSAGE,
  DESK_PAYMENT_RIGHT_UNRESOLVED_MESSAGE,
  PlainEntryError,
} from './entrySubmitErrorCopy';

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
 * MYK9-2656: whether this submit records money at the desk, as the server reads it
 * (submit_show_entries, MYK9-2520): a paid-at-desk method, or a received cash or check sent
 * as a payment record. The offline late entry asks a wider question (any status it will save
 * as paid), so it passes its own answer to the guard below.
 */
export function deskPaymentRecordsMoney(
  paymentMethod: PaymentMethod | undefined,
  paymentDetails: PaymentDetails | undefined
): boolean {
  return (
    paymentMethod === 'secretary_paid' ||
    paymentMethod === 'group_payment' ||
    secretaryReceivedMethod(paymentMethod, paymentDetails) !== null
  );
}

/**
 * MYK9-2656: refused BEFORE anything is written when a submit that records money (a fee above
 * zero on any entry) comes from a caller who may not record it. The held method or status is
 * never cleared or rewritten; the server stays the backstop online.
 *
 * Fails closed (owner, 2026-12-01): `undefined` means the club or the caller's roles are not
 * resolved yet, and an offline late entry is never checked by the server before it is saved
 * as paid, so only a resolved `true` lets a fee be recorded at the desk.
 */
export function assertMayRecordDeskPayment(
  recordsMoney: boolean,
  entryFees: readonly number[],
  canRecordDeskPayment: boolean | undefined
): void {
  if (canRecordDeskPayment === true || !recordsMoney) return;
  if (!entryFees.some(fee => fee > 0)) return;
  throw new PlainEntryError(
    canRecordDeskPayment === false
      ? DESK_PAYMENT_NOT_ALLOWED_MESSAGE
      : DESK_PAYMENT_RIGHT_UNRESOLVED_MESSAGE
  );
}
