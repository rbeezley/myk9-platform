/** MYK9-2479: how a saved desk payment is named in the upload queue. No imports: a leaf module. */
export const DESK_PAYMENT_TABLE = 'show_payments';
export const DESK_PAYMENT_RPC = 'record_enrollment_payment';

export function isDeskPaymentMutation(mutation: {
  tableName: string;
  rpc?: { name: string } | undefined;
}): boolean {
  return mutation.tableName === DESK_PAYMENT_TABLE && mutation.rpc?.name === DESK_PAYMENT_RPC;
}

/** A saved desk payment the ledger now holds, named by its entry form. */
export const DESK_PAYMENT_CONFIRMED_EVENT = 'myk9:desk-payment-confirmed';

export function announceDeskPaymentConfirmed(enrollmentId: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(DESK_PAYMENT_CONFIRMED_EVENT, { detail: { enrollmentId } }));
}
