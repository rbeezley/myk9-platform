// stripe-webhook boot state: environment, the Stripe and Supabase clients, and
// the small shared readers every event handler uses (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { lookupProcessingFee } from '../_shared/processingFee.ts';
import { requireStripeLivemode } from '../_shared/stripeMode.ts';
import {
  type RefundQueueDeps,
  type SessionRefundRequest,
  type SettlingRefund,
} from '../_shared/refundRequests.ts';
import { type SettleDeps } from '../_shared/refundSettlement.ts';

const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY')!;
export const stripeWebhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET')!;
// Connect-scoped event destination signs with its OWN secret; optional until
// the Connected-accounts destination exists in the dashboard.
export const stripeConnectWebhookSecret = Deno.env.get('STRIPE_CONNECT_WEBHOOK_SECRET');
const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
export const resendApiKey = Deno.env.get('RESEND_API_KEY');
export const FROM_EMAIL = 'myK9Show <notifications@myk9show.com>';

if (!stripeSecret || !stripeWebhookSecret || !supabaseUrl || !supabaseServiceKey) {
  throw new Error('Missing required environment variables');
}

export const stripe = new Stripe(stripeSecret, {
  appInfo: {
    name: 'myK9Show',
    version: '1.0.0',
  },
});
// Fails closed at boot on a key whose mode is unknown (MYK9-2187).
export const stripeLivemode = requireStripeLivemode(stripeSecret);

export const supabase = createClient(supabaseUrl, supabaseServiceKey);

// Refunds are never automatic (MYK9-876): charges this webhook cannot honor are
// queued in refund_requests for a site admin to approve, each in the same
// transaction as its fulfillment latch (Codex round 13 on #2689).
export const refundQueueDeps: RefundQueueDeps = {
  rpc: (fn, args) => supabase.rpc(fn, args),
  alertAdmin,
};

/**
 * The session's refund requests (any kind), read at the entry before any
 * first-time validation (Codex round 15 on #2689). Throws (5xx) when they
 * cannot be read.
 */
export async function refundRequestsForSession(sessionId: string): Promise<SessionRefundRequest[]> {
  const { data, error } = await supabase
    .from('refund_requests')
    .select('id, kind, status, amount_cents, reason, stripe_payment_intent_id')
    .eq('stripe_checkout_session_id', sessionId);
  if (error) {
    throw new Error(`Could not read the refund requests for ${sessionId}: ${error.message}`);
  }
  return (data ?? []) as SessionRefundRequest[];
}

/** Whether the session already has a stripe_orders row. Throws (5xx) when it cannot be read. */
export async function orderExistsForSession(sessionId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('stripe_orders')
    .select('id')
    .eq('stripe_checkout_session_id', sessionId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the order for ${sessionId}: ${error.message}`);
  return data !== null;
}

// Approved queued refunds settle on their own attempt row, ONLY from the
// refund's CURRENT state at Stripe (Codex rounds 1-4 on #2689). The event
// names the attempt; its payload status is never written. If Stripe cannot be
// reached, routeRefundByCurrentState throws and this webhook answers 5xx.
export const refundSettleDeps: SettleDeps = {
  ...refundQueueDeps,
  retrieveRefund: async id => (await stripe.refunds.retrieve(id)) as SettlingRefund,
  listRefundsPage: async params => {
    const page = await stripe.refunds.list(params);
    return { data: page.data as SettlingRefund[], has_more: page.has_more };
  },
};

/**
 * Stripe's actual processing fee (cents), read from the payment intent's latest charge
 * balance transaction (_shared/processingFee.ts). Every outcome except a fee becomes null:
 * the snapshot then records it as PENDING (never an estimated zero), per the
 * financial-reconciliation contract. Never throws; a committed payment must not be
 * disturbed by a missing fee lookup.
 */
export async function fetchProcessingFeeCents(
  paymentIntentId: string | null
): Promise<number | null> {
  if (!paymentIntentId) return null;
  const outcome = await lookupProcessingFee(stripe, { paymentIntentId });
  if (outcome.kind === 'fee') return outcome.feeCents;
  if (outcome.kind !== 'pending') {
    console.error(`Could not retrieve processing fee for intent ${paymentIntentId}:`, outcome);
  }
  return null;
}

/**
 * Log, and once per order alert, when a succeeded charge's Stripe processing fee could not
 * be captured. The missing fee is recorded as NULL (pending), never treated as zero.
 *
 * cron-stripe-fee-backfill (MYK9-2541) asks Stripe again every night for orders up to 30
 * days old. When it fills the fee in, it resolves this alert by its dedupe key (see
 * private.processing_fee_alert_keys); keep the key and that function together. An order
 * still missing its fee after 30 days ages out of the job and keeps this alert for a person.
 */
export async function warnMissingProcessingFee(
  paymentIntentId: string | null,
  context: string
): Promise<void> {
  console.error(
    `Processing fee PENDING for ${context} (intent ${paymentIntentId ?? 'unknown'}): ` +
      `net income cannot be finalized until the balance-transaction fee is captured; ` +
      `the nightly fee job retries it for 30 days.`
  );
  await alertAdmin(
    'Stripe processing fee not recorded yet: the nightly job retries it for 30 days.',
    `<p>The Stripe processing fee for ${context} (payment intent
     <code>${paymentIntentId ?? 'unknown'}</code>) was not available when the order was
     recorded (usually delayed balance-transaction data). The charge is stored and this
     order's net platform income is marked pending.</p>
     <p>Every night the fee job asks Stripe again, for orders up to 30 days old, and
     resolves this alert when it records the fee. If this alert is still open after 30
     days, read the fee from the payment intent's latest charge balance transaction in the
     Stripe dashboard and set <code>stripe_orders.stripe_processing_fee_cents</code> for
     that order; the next nightly run then resolves this alert.</p>`,
    {
      source: 'stripe-webhook',
      severity: 'warn',
      dedupeKey: `processing-fee-pending-${paymentIntentId ?? context}`,
    }
  );
}
