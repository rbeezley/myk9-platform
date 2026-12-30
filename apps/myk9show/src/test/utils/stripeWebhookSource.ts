import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The modules MYK9-2423 split out of stripe-webhook/index.ts, in the order their
 * code ran in the old single file. Source-pinned tests read them as one text, so
 * a contract pinned before the split ("the webhook contains X", "Y comes before Z")
 * keeps meaning the whole event path rather than whichever file now holds it.
 * A new handler module of the webhook's event path belongs here.
 */
export const STRIPE_WEBHOOK_EVENT_PATH_MODULES = [
  'index.ts',
  'webhookContext.ts',
  'refundEvents.ts',
  'chargeRefunded.ts',
  'connectAccountEvents.ts',
  'paidEntryHelpers.ts',
  'entryPaymentCompleted.ts',
  'cartReceipts.ts',
  'cartFulfillmentRun.ts',
  'payFinishPaymentLine.ts',
  'entryPaymentRequest.ts',
  'reviveExpiredClaim.ts',
  'sendEntryConfirmation.ts',
  'subscriptionEvents.ts',
] as const;

const WEBHOOK_DIR = resolve(__dirname, '../../../supabase/functions/stripe-webhook');

/**
 * The stripe-webhook event path's source: every module above, joined in order,
 * with the `export` keyword the split added to top-level declarations removed, so
 * a body slice that ends at the next `\nasync function` still ends there.
 */
export function readStripeWebhookSource(): string {
  return STRIPE_WEBHOOK_EVENT_PATH_MODULES.map(file =>
    readFileSync(resolve(WEBHOOK_DIR, file), 'utf8')
  )
    .join('\n')
    .replace(/^export (?=(?:async function|function|const|interface) )/gm, '');
}
