import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import { STAFF_CARD_OFFLINE_REASON } from '@/components/shows/RegistrationWorkflow/PaymentStep/usePaymentMethodResolution';

/**
 * MYK9-2931: the most class entries one card page can cover. The payment link carries the entry
 * ids in one Stripe metadata value, which holds at most 500 characters; 12 ids fit, 13 do not.
 * MYK9-2939 lifts that in stripe-payment-link, but this cap stays until that function is
 * deployed: a frontend released first would save entries the old function cannot charge.
 */
export const STAFF_CARD_MAX_ENTRIES = 12;

export const STAFF_CARD_TOO_MANY_MESSAGE = `One card payment can cover up to ${STAFF_CARD_MAX_ENTRIES} class entries. Remove some classes and take the card for these, then enter the rest as a second entry.`;

/**
 * MYK9-2931: refuses, before anything is written, a staff card entry the card page could not
 * take: the show-desk late entry (saved on this device first; the wizard does not offer card
 * there, this guards a loaded draft) and more class entries than one card page covers. Counted
 * over every selected class, so a later waitlist outcome can only make the batch smaller.
 */
export function assertStaffCardSubmittable({
  isLateEntryMode,
  classEntryCount,
}: {
  isLateEntryMode: boolean;
  classEntryCount: number;
}): void {
  if (isLateEntryMode) throw new PlainEntryError(STAFF_CARD_OFFLINE_REASON);
  if (classEntryCount > STAFF_CARD_MAX_ENTRIES) {
    throw new PlainEntryError(STAFF_CARD_TOO_MANY_MESSAGE);
  }
}
