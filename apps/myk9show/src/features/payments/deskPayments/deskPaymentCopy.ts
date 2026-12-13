/** MYK9-2479: what the desk reads about a payment kept on this device. No emojis (owner, 2026-12-12). */

/** Kept while the browser was offline: it never left this device. */
export const DESK_PAYMENT_KEPT =
  'No connection. The payment is saved on this device and sends on its own when the connection is back.';

/** Kept after a send with no answer: it may already be recorded, and resending cannot add it twice. */
export const DESK_PAYMENT_KEPT_UNCONFIRMED =
  'myK9Show did not answer. The payment is saved on this device and is sent again on its own with the same payment id, so it can never be counted twice.';

/** Offline and the device would not store it: nothing left this device. */
export const DESK_PAYMENT_NOT_KEPT =
  'No connection, and this payment could not be saved on this device. It is still in this dialog: record it again when you are back online.';

/** A send began, then it could not be kept: it may be recorded. */
export const DESK_PAYMENT_UNCONFIRMED_NOT_KEPT =
  "We could not confirm this payment was saved, and it could not be kept on this device. Check the form's payments before you record it again.";

export const LEDGER_UNCONFIRMED_NO_ACCOUNT =
  'No connection, and this device does not know who is signed in, so the payment was not saved. It is still in this dialog: record it again when you are back online.';

/** Form-wide changes wait until this device has sent the form's payments. */
export const FORM_CHANGE_WAITS_FOR_DEVICE =
  'A payment for this form is saved on this device and has not been sent yet. Change the whole form once it has sent.';

export const OTHER_ACCOUNT_WAITING = (count: number) =>
  count === 1
    ? 'A payment for this form was saved on this device under another account. It sends when that account signs in here.'
    : `${count} payments for this form were saved on this device under another account. They send when that account signs in here.`;

export const STILL_UNREACHABLE =
  'Still no connection to myK9Show. The payment stays saved on this device.';

export const NOT_SIGNED_IN_AS_OWNER =
  'This payment was saved under another account. Sign in with that account on this device to send it.';
