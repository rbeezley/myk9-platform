import { supabase } from '@/lib/supabase';
import { ensureError } from '@myk9/core';
import { logger } from '@/services/LoggingService';
import {
  PAYMENT_LINK_FAILED,
  PAYMENT_LINK_SERVER_MESSAGES,
  readPaymentLinkServerMessage,
} from './paymentLinkMessages';

export type EntryPaymentLinkResult =
  | {
      ok: true;
      url: string;
      subtotalCents: number;
      platformFeeCents: number;
      totalCents: number;
    }
  | { ok: false; message: string };

/**
 * A secretary's Stripe card page for entries awaiting payment (`stripe-payment-link`). Shared by
 * Request payment (a link sent to the exhibitor) and MYK9-2931's card taken at the desk (the same
 * page, opened by the secretary). Only the server answers in PAYMENT_LINK_SERVER_MESSAGES are
 * shown as said; anything else is logged and answered with PAYMENT_LINK_FAILED.
 */
export async function requestEntryPaymentLink({
  entryIds,
  successUrl,
  cancelUrl,
}: {
  entryIds: string[];
  successUrl: string;
  cancelUrl: string;
}): Promise<EntryPaymentLinkResult> {
  try {
    const { data, error } = await supabase.functions.invoke('stripe-payment-link', {
      body: { entry_ids: entryIds, success_url: successUrl, cancel_url: cancelUrl },
    });
    if (error) {
      const serverMessage = await readPaymentLinkServerMessage(error);
      const known = PAYMENT_LINK_SERVER_MESSAGES[serverMessage ?? ''];
      if (!known) {
        logger.error('Payment link failed', 'secretary', { serverMessage }, error);
      }
      return { ok: false, message: known ?? PAYMENT_LINK_FAILED };
    }
    if (typeof data?.url !== 'string' || data.url === '') {
      logger.error('Payment link answered without a url', 'secretary', {});
      return { ok: false, message: PAYMENT_LINK_FAILED };
    }
    return {
      ok: true,
      url: data.url,
      subtotalCents: data.subtotal_cents ?? 0,
      platformFeeCents: data.platform_fee_cents ?? 0,
      totalCents: data.total_cents ?? 0,
    };
  } catch (err) {
    logger.error('Payment link failed', 'secretary', {}, ensureError(err));
    return { ok: false, message: PAYMENT_LINK_FAILED };
  }
}
