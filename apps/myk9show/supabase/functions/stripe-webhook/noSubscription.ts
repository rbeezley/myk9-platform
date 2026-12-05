import { throwIfDbError, type DbError } from './transientDbError.ts';

type WriteResult = PromiseLike<{ error: unknown }>;

interface NoSubscriptionClient {
  from(table: 'stripe_subscriptions' | 'exhibitor_profiles'): {
    update(values: Record<string, unknown>): {
      eq(column: string, value: string): WriteResult;
    };
    upsert(values: Record<string, unknown>, options: { onConflict: string }): WriteResult;
  };
}

/**
 * Persist the no-subscription state before downgrading the profile. Each write
 * that fails throws (MYK9-2436), so the webhook answers 5xx and Stripe retries;
 * every write here is idempotent, so a retry repeats nothing harmful.
 */
export async function persistNoSubscription(
  supabase: NoSubscriptionClient,
  stripeCustomer: { id: string; person_id: string },
  stripeCustomerId: string
): Promise<void> {
  // Update to no subscription state
  const { error: staleSubscriptionError } = await supabase
    .from('stripe_subscriptions')
    .update({ status: 'none' })
    .eq('customer_id', stripeCustomer.id);
  throwIfDbError(
    staleSubscriptionError as DbError | null,
    `Could not clear the stale subscriptions of ${stripeCustomerId}`
  );

  const { error: noSubscriptionError } = await supabase.from('stripe_subscriptions').upsert(
    {
      customer_id: stripeCustomer.id,
      stripe_subscription_id: `none_${stripeCustomerId}`,
      status: 'none',
    },
    {
      onConflict: 'stripe_subscription_id',
    }
  );

  throwIfDbError(
    noSubscriptionError as DbError | null,
    `Could not record that ${stripeCustomerId} has no subscription`
  );

  // Reset exhibitor profile subscription
  const { error: profileError } = await supabase
    .from('exhibitor_profiles')
    .update({
      subscription_tier: 'free',
      subscription_expires_at: null,
    })
    .eq('person_id', stripeCustomer.person_id);
  throwIfDbError(
    profileError as DbError | null,
    `Could not reset the profile tier for ${stripeCustomerId}`
  );
}
