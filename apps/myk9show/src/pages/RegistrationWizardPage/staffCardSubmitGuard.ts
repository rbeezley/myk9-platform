import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import { MAX_ENTRIES_PER_PAYMENT_LINK } from '../../../supabase/functions/_shared/entryIdsMetadata';

/**
 * MYK9-2931: the most class entries one card page can cover. MYK9-2939 split the entry ids over
 * several Stripe metadata values (stripe-payment-link v45, deployed 2026-12-11), so the limit is
 * now Stripe Checkout's 100 line items less the service fee (MYK9-2945).
 */
export const STAFF_CARD_MAX_ENTRIES = MAX_ENTRIES_PER_PAYMENT_LINK;

export const STAFF_CARD_TOO_MANY_MESSAGE = `One card payment can cover up to ${STAFF_CARD_MAX_ENTRIES} class entries. Remove some classes and take the card for these, then enter the rest as a second entry.`;

/**
 * MYK9-2931: refuses, before anything is written, a staff card entry with more class entries than
 * one card page covers. (No internet is refused where the entry is saved, MYK9-3666.) Counted
 * over every selected class, so a later waitlist outcome can only make the batch smaller.
 */
export function assertStaffCardSubmittable({ classEntryCount }: { classEntryCount: number }): void {
  if (classEntryCount > STAFF_CARD_MAX_ENTRIES) {
    throw new PlainEntryError(STAFF_CARD_TOO_MANY_MESSAGE);
  }
}
