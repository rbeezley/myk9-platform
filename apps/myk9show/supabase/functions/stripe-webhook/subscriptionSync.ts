// Subscription sync for the subscription, invoice and subscription-checkout
// events (MYK9-2436, owner rule "Always re-read Stripe, then retry").
//
// Stripe can deliver an old event after a newer one (a cancelled subscription
// after its replacement), so the tier never comes from the event's
// subscription. It comes from every active or trialing subscription the
// customer holds at Stripe NOW, paged in full; the member goes to Free only
// when none exists. Every read and write failure throws, so the webhook answers
// 5xx and Stripe redelivers the event; a retry repeats only idempotent writes.
//
// Kept free of Deno and npm imports so vitest can run it.

import { eventModeDisposition } from './eventMode.ts';
import { throwIfSingleReadFailed, type DbError } from './transientDbError.ts';

/** The subscription fields this sync reads (Stripe.Subscription). */
export interface StripeSubscriptionState {
  id: string;
  status: string;
  items: { data: Array<{ price: { id: string } }> };
  current_period_start: number;
  current_period_end: number;
  cancel_at_period_end: boolean;
  canceled_at: number | null;
}

export type SubscriptionTier = 'free' | 'premium';

/** The statuses that grant the paid tier. past_due and unpaid do not (unchanged). */
export const ENTITLING_STATUSES = ['active', 'trialing'] as const;
type EntitlingStatus = (typeof ENTITLING_STATUSES)[number];

export interface StripeCustomerRow {
  id: string;
  person_id: string;
}

export interface SubscriptionSyncDeps {
  /** The mode of this function's Stripe key. */
  keyLivemode: boolean;
  /** stripe_customers by Stripe id and mode, `.single()`-shaped. */
  loadCustomer: (
    stripeCustomerId: string,
    livemode: boolean
  ) => Promise<{ data: StripeCustomerRow | null; error: DbError | null }>;
  retrieveSubscription: (subscriptionId: string) => Promise<StripeSubscriptionState>;
  listSubscriptionsPage: (params: {
    customer: string;
    status: EntitlingStatus | 'all';
    limit: number;
    starting_after?: string;
  }) => Promise<{ data: StripeSubscriptionState[]; has_more: boolean }>;
  /** Upsert one stripe_subscriptions row; throws when the write fails. */
  upsertSubscription: (row: Record<string, unknown>) => Promise<void>;
  /** Update the member's exhibitor_profiles tier; throws when the write fails. */
  updateProfile: (
    personId: string,
    patch: { subscription_tier: SubscriptionTier; subscription_expires_at: string | null }
  ) => Promise<void>;
  /** noSubscription.ts: the customer has no subscription at all. Throws when a write fails. */
  persistNoSubscription: (customer: StripeCustomerRow, stripeCustomerId: string) => Promise<void>;
  tierForPrice: (priceId: string | undefined) => SubscriptionTier;
}

export interface SubscriptionSyncRequest {
  stripeCustomerId: string;
  /** The subscription the event names, when it names one. */
  knownSubscriptionId?: string;
  /** The event object's own livemode. */
  livemode: boolean;
}

export type SubscriptionSyncOutcome =
  | { kind: 'test-event-ignored' }
  | { kind: 'customer-not-found' }
  | { kind: 'no-subscription' }
  | { kind: 'synced'; tier: SubscriptionTier; expiresAt: string | null };

const PAGE_LIMIT = 100;

/** Every subscription of one status for the customer, following has_more to the end. */
export async function listAllSubscriptions(
  deps: Pick<SubscriptionSyncDeps, 'listSubscriptionsPage'>,
  customer: string,
  status: EntitlingStatus
): Promise<StripeSubscriptionState[]> {
  const all: StripeSubscriptionState[] = [];
  let startingAfter: string | undefined;
  for (;;) {
    const page = await deps.listSubscriptionsPage({
      customer,
      status,
      limit: PAGE_LIMIT,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    all.push(...page.data);
    const last = page.data[page.data.length - 1];
    if (!page.has_more || !last) return all;
    startingAfter = last.id;
  }
}

function isoFromEpoch(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

function subscriptionRow(customerRowId: string, subscription: StripeSubscriptionState) {
  return {
    customer_id: customerRowId,
    stripe_subscription_id: subscription.id,
    stripe_price_id: subscription.items.data[0]?.price.id,
    status: subscription.status,
    current_period_start: isoFromEpoch(subscription.current_period_start),
    current_period_end: isoFromEpoch(subscription.current_period_end),
    cancel_at_period_end: subscription.cancel_at_period_end,
    cancelled_at: subscription.canceled_at ? isoFromEpoch(subscription.canceled_at) : null,
  };
}

/**
 * The tier the live subscriptions grant: premium while any of them is on a
 * premium price, expiring at the latest such period end; otherwise free.
 */
export function entitlementFrom(
  live: StripeSubscriptionState[],
  tierForPrice: (priceId: string | undefined) => SubscriptionTier
): { tier: SubscriptionTier; expiresAt: string | null } {
  let latestEnd: number | null = null;
  for (const subscription of live) {
    if (tierForPrice(subscription.items.data[0]?.price.id) !== 'premium') continue;
    if (latestEnd === null || subscription.current_period_end > latestEnd) {
      latestEnd = subscription.current_period_end;
    }
  }
  return latestEnd === null
    ? { tier: 'free', expiresAt: null }
    : { tier: 'premium', expiresAt: isoFromEpoch(latestEnd) };
}

export async function syncSubscription(
  deps: SubscriptionSyncDeps,
  request: SubscriptionSyncRequest
): Promise<SubscriptionSyncOutcome> {
  const { stripeCustomerId, knownSubscriptionId, livemode } = request;
  const mode = eventModeDisposition(
    deps.keyLivemode,
    livemode,
    `Subscription event for ${stripeCustomerId}`
  );
  if (mode === 'ignore-test-event') {
    console.log(
      `Test-mode subscription event for ${stripeCustomerId} at a live key: nothing is written`
    );
    return { kind: 'test-event-ignored' };
  }

  const lookup = await deps.loadCustomer(stripeCustomerId, livemode);
  throwIfSingleReadFailed(lookup.error, `Could not read the Stripe customer ${stripeCustomerId}`);
  const customer = lookup.data;
  if (!customer) {
    console.log(`Stripe customer ${stripeCustomerId} is not one of ours: nothing to sync`);
    return { kind: 'customer-not-found' };
  }

  // Stripe's current copy of the subscription the event names (never the
  // payload). Without one, the most recent subscription keeps its row current.
  const named = knownSubscriptionId
    ? [await deps.retrieveSubscription(knownSubscriptionId)]
    : (await deps.listSubscriptionsPage({ customer: stripeCustomerId, status: 'all', limit: 1 }))
        .data;

  const live: StripeSubscriptionState[] = [];
  for (const status of ENTITLING_STATUSES) {
    live.push(...(await listAllSubscriptions(deps, stripeCustomerId, status)));
  }

  if (named.length === 0 && live.length === 0) {
    await deps.persistNoSubscription(customer, stripeCustomerId);
    console.log(`No subscriptions for customer ${stripeCustomerId}: tier free`);
    return { kind: 'no-subscription' };
  }

  const toWrite = new Map<string, StripeSubscriptionState>();
  for (const subscription of [...named, ...live]) toWrite.set(subscription.id, subscription);
  for (const subscription of toWrite.values()) {
    await deps.upsertSubscription(subscriptionRow(customer.id, subscription));
  }

  const { tier, expiresAt } = entitlementFrom(live, deps.tierForPrice);
  await deps.updateProfile(customer.person_id, {
    subscription_tier: tier,
    subscription_expires_at: expiresAt,
  });
  console.log(
    `Synced subscriptions for customer ${stripeCustomerId}: ${live.length} active or trialing, tier ${tier}`
  );
  return { kind: 'synced', tier, expiresAt };
}
