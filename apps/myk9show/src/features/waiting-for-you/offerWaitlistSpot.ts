import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import { readPaymentLinkServerMessage } from '@/components/entries/management/paymentLinkMessages';
import { WITHDRAWAL_DISCLOSURE_TOO_LONG_MESSAGE } from '@/features/payments/withdrawalPolicyText';
import { paymentLinkReturnUrls } from '@/features/payments/paymentLinkReturn';
import { promoteWaitlistEntry, sendWaitlistOfferMessage } from '@/services/database/waitlists';

async function createWaitlistPaymentLink(entryId: string, showId: string): Promise<string> {
  const { successUrl, cancelUrl } = paymentLinkReturnUrls(window.location.origin, showId);
  const { data, error } = await supabase.functions.invoke('stripe-payment-link', {
    body: {
      entry_ids: [entryId],
      success_url: successUrl,
      cancel_url: cancelUrl,
    },
  });
  if (error) throw error;
  if (!data?.url || typeof data.url !== 'string') {
    throw new Error('Payment link response did not include a URL');
  }
  return data.url;
}

/**
 * Send the offered exhibitor the in-app offer message. The database writes it
 * (send_waitlist_offer_message), through the same function an automatic offer uses, so both paths
 * send the same message (MYK9-1003). A failure here never blocks the offer: the row is already
 * `offered` and its email and push are queued by the database. The secretary IS told (toast): the
 * offer is time-boxed, and a silent failure would let it tick toward expiry while they believe the
 * exhibitor heard.
 */
async function notifyOfferedExhibitor(waitlistEntryId: string, paymentLinkUrl: string | null) {
  try {
    const outcome = await sendWaitlistOfferMessage(waitlistEntryId, paymentLinkUrl);
    if (outcome === 'sent') return;
    logger.error('Waitlist offer: in-app message not sent', 'secretary', {
      waitlistEntryId,
      outcome,
    });
    toast.warning(
      outcome === 'no_account'
        ? 'Spot offered. This exhibitor has no app account yet, so contact them another way.'
        : "Spot offered, but the in-app notification didn't send."
    );
  } catch (err) {
    logger.error(
      'Waitlist offer: failed to notify exhibitor',
      'secretary',
      { waitlistEntryId },
      err as Error
    );
    toast.warning("Spot offered, but the in-app notification didn't send.");
  }
}

/** How the offer ended. A failed payment link leaves the spot held, so callers must show it. */
export interface WaitlistOfferOutcome {
  /** The entry the offer made; the payment link is for this one. */
  promotedEntryId: string;
  paymentLink: 'created' | 'not_needed' | 'failed';
}

/** The words for a payment link that could not be made. */
async function paymentLinkWarning(err: unknown): Promise<string> {
  // MYK9-1976: a policy too long for the payment page is refused on purpose, and retrying from
  // the entry list would be refused the same way; say what to change.
  const serverMessage = await readPaymentLinkServerMessage(err);
  return serverMessage === WITHDRAWAL_DISCLOSURE_TOO_LONG_MESSAGE
    ? `Spot offered, but no payment link was made. ${WITHDRAWAL_DISCLOSURE_TOO_LONG_MESSAGE}`
    : 'Spot offered, but the payment link could not be created. Request payment from the entry list.';
}

/**
 * Offer a waiting dog its spot: the one path the Waitlist tab's Offer dialog and the Show Desk
 * card (MYK9-2834) share. Promotes the entry (the server starts the payment window and queues the
 * email), makes the payment link unless the dog was entered by mail, and sends the in-app message.
 * A refusal from the server (including a trial that has already taken place) is thrown for the
 * caller to word; the later steps only warn.
 */
export async function offerWaitlistSpot(input: {
  showId: string;
  waitlistEntryId: string;
  joinedVia: string | null | undefined;
}): Promise<WaitlistOfferOutcome> {
  const { showId, waitlistEntryId, joinedVia } = input;
  const promotedEntryId = await promoteWaitlistEntry(waitlistEntryId);

  let paymentLinkUrl: string | null = null;
  let paymentLink: WaitlistOfferOutcome['paymentLink'] =
    joinedVia === 'mail_in' ? 'not_needed' : 'created';
  if (joinedVia !== 'mail_in') {
    try {
      paymentLinkUrl = await createWaitlistPaymentLink(promotedEntryId, showId);
    } catch (err) {
      paymentLink = 'failed';
      logger.error(
        'Waitlist offer: failed to create payment link',
        'secretary',
        { waitlistEntryId, promotedEntryId },
        err as Error
      );
      toast.warning(await paymentLinkWarning(err));
    }
  }

  await notifyOfferedExhibitor(waitlistEntryId, paymentLinkUrl);
  return { promotedEntryId, paymentLink };
}

/**
 * S5 (MYK9-3190): try the payment link again for a spot that is already offered. Nothing is
 * promoted twice; on success the exhibitor is sent the offer message with the link. Returns the
 * words for a failure, or null when the link was made.
 */
export async function retryWaitlistPaymentLink(input: {
  showId: string;
  waitlistEntryId: string;
  promotedEntryId: string;
}): Promise<string | null> {
  try {
    const url = await createWaitlistPaymentLink(input.promotedEntryId, input.showId);
    await notifyOfferedExhibitor(input.waitlistEntryId, url);
    return null;
  } catch (err) {
    logger.error(
      'Waitlist offer: payment link retry failed',
      'secretary',
      { waitlistEntryId: input.waitlistEntryId, promotedEntryId: input.promotedEntryId },
      err as Error
    );
    return paymentLinkWarning(err);
  }
}
