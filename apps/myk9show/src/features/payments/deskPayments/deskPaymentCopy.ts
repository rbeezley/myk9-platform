/** MYK9-2479: what the desk reads about a payment kept on this device. No emojis (owner, 2026-12-12). */

export const DESK_PAYMENT_KEPT =
  'No connection to myK9Show. The payment is saved on this device and sends on its own when the connection is back.';

export const DESK_PAYMENT_NOT_KEPT =
  'This payment could not be saved on this device. Write it down and record it again when you are back online.';

export const LEDGER_UNCONFIRMED_NO_ACCOUNT =
  'We could not reach myK9Show, and this device does not know who is signed in, so the payment was not saved. Write it down and record it again when you are back online.';

/** Form-wide changes wait until this device has sent the form's payments. */
export const FORM_CHANGE_WAITS_FOR_DEVICE =
  'A payment for this form is saved on this device and has not been sent yet. Change the whole form once it has sent.';

export const OTHER_ACCOUNT_WAITING = (count: number) =>
  count === 1
    ? 'A payment for this form was saved on this device under another account. It sends when that account signs in here.'
    : `${count} payments for this form were saved on this device under another account. They send when that account signs in here.`;

export const STILL_UNREACHABLE =
  'Still no connection to myK9Show. The payment stays saved on this device.';
