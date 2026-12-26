import type { DevicePayment } from './deskPaymentDevice';

/**
 * MYK9-2481: a saved payment that will send without anyone doing anything. A payment held behind
 * a late entry whose save stopped needs the secretary to look at that entry, so it is not.
 */
export function isSendingOnItsOwn(payment: DevicePayment): boolean {
  return payment.state === 'waiting' && !payment.entryNotSaved;
}
