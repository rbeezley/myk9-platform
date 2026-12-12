import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import { STAFF_CARD_OFFLINE_REASON } from '@/components/shows/RegistrationWorkflow/PaymentStep/usePaymentMethodResolution';
import { MAX_ENTRIES_PER_PAYMENT_LINK } from '../../../supabase/functions/_shared/entryIdsMetadata';

/**
 * MYK9-2931: the most class entries one card page can cover. MYK9-2939 split the entry ids over
 * several Stripe metadata values (stripe-payment-link v45, deployed 2026-12-11), so the limit is
 * now Stripe Checkout's 100 line items less the service fee (MYK9-2945).
 */
export const STAFF_CARD_MAX_ENTRIES = MAX_ENTRIES_PER_PAYMENT_LINK;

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
