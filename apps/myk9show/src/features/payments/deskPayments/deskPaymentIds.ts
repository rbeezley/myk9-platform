/** MYK9-2479: how a saved desk payment is named in the upload queue. No imports: a leaf module. */
export const DESK_PAYMENT_TABLE = 'show_payments';
export const DESK_PAYMENT_RPC = 'record_enrollment_payment';
/**
 * MYK9-2481: the same payment named by its ENTRY, for a late entry saved on this device before
 * it had an entry form. The server finds the form the entry was given and records it there.
 */
export const DESK_ENTRY_PAYMENT_RPC = 'record_entry_form_payment';

export function isDeskPaymentMutation(mutation: {
  tableName: string;
  rpc?: { name: string } | undefined;
}): boolean {
  return (
    mutation.tableName === DESK_PAYMENT_TABLE &&
    (mutation.rpc?.name === DESK_PAYMENT_RPC || mutation.rpc?.name === DESK_ENTRY_PAYMENT_RPC)
  );
}

/** A saved desk payment the ledger now holds, named by its entry form. */
export const DESK_PAYMENT_CONFIRMED_EVENT = 'myk9:desk-payment-confirmed';

/**
 * MYK9-2481: a payment saved on a late entry before it had a form has no form id here; it is
 * named by its client payment id instead, and the server says which form it landed on.
 */
export function announceDeskPaymentConfirmed(enrollmentId: string, clientPaymentId?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(DESK_PAYMENT_CONFIRMED_EVENT, { detail: { enrollmentId, clientPaymentId } })
  );
}
