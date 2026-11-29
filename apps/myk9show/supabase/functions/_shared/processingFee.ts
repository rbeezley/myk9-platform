// Stripe's processing fee for one order, read from the charge's balance transaction.
// Shared by the webhook (at order time) and cron-stripe-fee-backfill (MYK9-2541, nightly
// retry). Deno-free and structurally typed so vitest can drive it with a stubbed client.
import { extractProcessingFeeCents } from './orderSnapshot.ts';

type ExpandableCharge = string | { balance_transaction?: string | { fee?: number | null } | null };

interface PaymentIntentLike {
  latest_charge?: ExpandableCharge | null;
}

interface CheckoutSessionLike {
  payment_intent?: string | PaymentIntentLike | null;
}

/** The two Stripe reads the lookup needs; the real Stripe client satisfies it. */
export interface ProcessingFeeStripe {
  paymentIntents: {
    retrieve(id: string, params: { expand: string[] }): Promise<PaymentIntentLike>;
  };
  checkout: {
    sessions: {
      retrieve(id: string, params: { expand: string[] }): Promise<CheckoutSessionLike>;
    };
  };
}

/**
 * - `fee`: Stripe's fee in cents;
 * - `pending`: the charge or its balance transaction does not exist yet;
 * - `not_found`: Stripe has no such intent or session (`resource_missing`), or nothing to look up;
 * - `config_error`: the key is rejected (authentication or permission), so no lookup can work;
 * - `transient`: rate limit, connection, Stripe 5xx or anything unrecognised: try again later.
 */
export type ProcessingFeeOutcome =
  | { kind: 'fee'; feeCents: number }
  | { kind: 'pending' }
  | { kind: 'not_found'; message: string }
  | { kind: 'config_error'; message: string }
  | { kind: 'transient'; message: string };

const INTENT_EXPAND = ['latest_charge.balance_transaction'];
const SESSION_EXPAND = ['payment_intent.latest_charge.balance_transaction'];

function feeFromIntent(intent: PaymentIntentLike | null | undefined): ProcessingFeeOutcome {
  const charge = intent?.latest_charge;
  if (!charge || typeof charge === 'string') return { kind: 'pending' };
  const feeCents = extractProcessingFeeCents(charge);
  return feeCents === null ? { kind: 'pending' } : { kind: 'fee', feeCents };
}

export function classifyStripeError(error: unknown): ProcessingFeeOutcome {
  const e = (error ?? {}) as { type?: unknown; code?: unknown; message?: unknown };
  const message = typeof e.message === 'string' ? e.message : String(error);
  if (e.type === 'StripeAuthenticationError' || e.type === 'StripePermissionError') {
    return { kind: 'config_error', message };
  }
  if (e.code === 'resource_missing') return { kind: 'not_found', message };
  return { kind: 'transient', message };
}

/** Never throws. Prefers the payment intent; falls back to the checkout session. */
export async function lookupProcessingFee(
  stripe: ProcessingFeeStripe,
  ids: { paymentIntentId: string | null; checkoutSessionId?: string | null }
): Promise<ProcessingFeeOutcome> {
  try {
    if (ids.paymentIntentId) {
      const intent = await stripe.paymentIntents.retrieve(ids.paymentIntentId, {
        expand: INTENT_EXPAND,
      });
      return feeFromIntent(intent);
    }
    if (ids.checkoutSessionId) {
      const session = await stripe.checkout.sessions.retrieve(ids.checkoutSessionId, {
        expand: SESSION_EXPAND,
      });
      const intent = session.payment_intent;
      if (!intent) return { kind: 'not_found', message: 'checkout session has no payment intent' };
      // An unexpanded id means Stripe did not expand it; read the intent itself.
      if (typeof intent === 'string') {
        return feeFromIntent(
          await stripe.paymentIntents.retrieve(intent, { expand: INTENT_EXPAND })
        );
      }
      return feeFromIntent(intent);
    }
    return { kind: 'not_found', message: 'order has no payment intent or checkout session' };
  } catch (error) {
    return classifyStripeError(error);
  }
}
