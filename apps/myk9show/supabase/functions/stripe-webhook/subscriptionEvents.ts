// Premium subscription checkout, subscription and invoice events
// (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { parsePremiumPriceIds, priceIdToTier } from '../_shared/premiumPrices.ts';
import { throwIfDbError } from './transientDbError.ts';
import { persistNoSubscription } from './noSubscription.ts';
import { syncSubscription, type StripeSubscriptionState } from './subscriptionSync.ts';
import {
  queueDuplicateSubscriptions,
  type DuplicateLookupStripe,
} from './duplicateSubscription.ts';
import { stripe, stripeLivemode, supabase, refundQueueDeps } from './webhookContext.ts';

/**
 * Handle subscription checkout completion
 */
export async function handleSubscriptionCheckoutCompleted(session: Stripe.Checkout.Session) {
  const customerId = session.customer as string;
  if (!customerId) {
    console.error('No customer ID in session');
    return;
  }

  // Use the specific subscription ID from the session instead of a customer-level
  // list (limit:1 ordering would pick the wrong sub if the user has duplicates).
  const subscriptionId =
    typeof session.subscription === 'string'
      ? session.subscription
      : (session.subscription as { id?: string } | null)?.id;

  const synced = await syncSubscriptionFromStripe(
    customerId,
    subscriptionId ?? undefined,
    session.livemode
  );
  // MYK9-2497: a second live subscription is queued for a refund approval.
  if (synced.kind === 'synced') {
    const lookup = stripe as unknown as DuplicateLookupStripe;
    await queueDuplicateSubscriptions(
      { stripe: lookup, queue: refundQueueDeps },
      customerId,
      session
    );
  }
}

/**
 * Handle subscription changes (created, updated, deleted)
 */
export async function handleSubscriptionChange(subscription: Stripe.Subscription) {
  const customerId = subscription.customer as string;
  console.log(`Subscription ${subscription.status} for customer: ${customerId}`);

  // Stripe's current copy of this subscription is written; the tier comes from
  // all of the customer's live subscriptions, never this payload (MYK9-2436).
  await syncSubscriptionFromStripe(customerId, subscription.id, subscription.livemode);
}

/**
 * Handle successful invoice payment (subscription renewal)
 */
export async function handleInvoicePaid(invoice: Stripe.Invoice) {
  const customerId = invoice.customer as string;
  if (!customerId) return;

  console.log(`Invoice paid for customer: ${customerId}`);
  const subscriptionId =
    typeof invoice.subscription === 'string'
      ? invoice.subscription
      : (invoice.subscription as { id?: string } | null)?.id;
  await syncSubscriptionFromStripe(customerId, subscriptionId ?? undefined, invoice.livemode);
}

/**
 * Handle failed invoice payment
 */
export async function handleInvoicePaymentFailed(invoice: Stripe.Invoice) {
  const customerId = invoice.customer as string;
  if (!customerId) return;

  console.log(`Invoice payment failed for customer: ${customerId}`);
  const subscriptionId =
    typeof invoice.subscription === 'string'
      ? invoice.subscription
      : (invoice.subscription as { id?: string } | null)?.id;
  await syncSubscriptionFromStripe(customerId, subscriptionId ?? undefined, invoice.livemode);
}

/**
 * Sync the customer's subscriptions from Stripe's current state
 * (subscriptionSync.ts, MYK9-2436). Every failed read or write throws, so
 * Stripe redelivers the event.
 */
async function syncSubscriptionFromStripe(
  stripeCustomerId: string,
  knownSubscriptionId: string | undefined,
  livemode: boolean
) {
  return await syncSubscription(
    {
      keyLivemode: stripeLivemode,
      loadCustomer: async (customerId, mode) =>
        await supabase
          .from('stripe_customers')
          .select('id, person_id')
          .eq('stripe_customer_id', customerId)
          .eq('livemode', mode)
          .single(),
      retrieveSubscription: async id =>
        (await stripe.subscriptions.retrieve(id)) as unknown as StripeSubscriptionState,
      listSubscriptionsPage: async params => {
        const page = await stripe.subscriptions.list(params);
        return {
          data: page.data as unknown as StripeSubscriptionState[],
          has_more: page.has_more,
        };
      },
      upsertSubscription: async row => {
        const { error } = await supabase
          .from('stripe_subscriptions')
          .upsert(row, { onConflict: 'stripe_subscription_id' });
        throwIfDbError(error, `Could not sync subscription ${String(row.stripe_subscription_id)}`);
      },
      updateProfile: async (personId, patch) => {
        const { error } = await supabase
          .from('exhibitor_profiles')
          .update(patch)
          .eq('person_id', personId);
        throwIfDbError(error, `Could not update the subscription tier for ${stripeCustomerId}`);
      },
      persistNoSubscription: (customer, customerId) =>
        persistNoSubscription(supabase, customer, customerId),
      tierForPrice: mapPriceToTier,
    },
    { stripeCustomerId, knownSubscriptionId, livemode }
  );
}

/**
 * Map Stripe price ID to subscription tier
 */
// INTENT: Two tiers only — Free and Premium. Every configured price ID maps to
// 'premium'. Ids come from the PREMIUM_PRICE_IDS secret (comma-separated;
// sandbox + live + annual coexist) with the original live ids as fallback so a
// missing secret never downgrades a paying subscriber.
const LIVE_PREMIUM_PRICE_IDS = [
  'price_1RHz4VAtHgBcw875bF7McPNd', // Was "Excellent" (clubs) — now Premium
  'price_1RHz3bAtHgBcw875o2gdNaYW', // Was "Advanced" (exhibitors) — now Premium
];
const premiumPriceIds = parsePremiumPriceIds(
  Deno.env.get('PREMIUM_PRICE_IDS'),
  LIVE_PREMIUM_PRICE_IDS
);

function mapPriceToTier(priceId: string | undefined): 'free' | 'premium' {
  return priceIdToTier(priceId, premiumPriceIds);
}
