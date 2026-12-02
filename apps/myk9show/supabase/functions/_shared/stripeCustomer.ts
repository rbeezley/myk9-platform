// The stripe_customers row for a person: the Stripe customer a Checkout Session names, so
// Stripe fills in the payer's email and the webhook can find whose form the order belongs to.
// Moved from stripe-checkout (MYK9-2681) so the waitlist claim link shares it.

import type Stripe from 'npm:stripe@17.7.0';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import { forgetStaleStripeCustomer } from './staleStripeCustomer.ts';

export interface StripeCustomerDeps {
  supabase: SupabaseClient;
  stripe: Stripe;
  livemode: boolean;
}

/**
 * Get existing Stripe customer or create a new one
 * Also syncs to exhibitor_profiles if exists
 */
export async function getOrCreateStripeCustomer(
  { supabase, stripe, livemode: stripeLivemode }: StripeCustomerDeps,
  user: { id: string; email?: string },
  personId: string
): Promise<string | null> {
  const currentEmail = user.email?.trim() || undefined;

  // Check for existing customer
  const { data: existing, error: lookupError } = await supabase
    .from('stripe_customers')
    .select('stripe_customer_id, email')
    .eq('person_id', personId)
    .eq('livemode', stripeLivemode)
    .maybeSingle();

  if (lookupError) {
    console.error('Error looking up stripe customer:', lookupError);
    return null;
  }

  if (existing?.stripe_customer_id) {
    const staleCustomerId = existing.stripe_customer_id;
    const forgetStale = () =>
      forgetStaleStripeCustomer(
        staleCustomerId,
        () =>
          supabase
            .from('stripe_customers')
            .delete()
            .eq('person_id', personId)
            .eq('livemode', stripeLivemode)
            // Only the mapping observed stale: a concurrent request may already
            // have saved its replacement, which must survive.
            .eq('stripe_customer_id', staleCustomerId),
        console.error
      );
    try {
      const customer = await stripe.customers.retrieve(existing.stripe_customer_id);
      if ('deleted' in customer && customer.deleted === true) {
        if (!(await forgetStale())) return null;
      } else {
        if (currentEmail && customer.email !== currentEmail) {
          await stripe.customers.update(existing.stripe_customer_id, {
            email: currentEmail,
          });
        }

        if (currentEmail && existing.email !== currentEmail) {
          const { error: emailSyncError } = await supabase
            .from('stripe_customers')
            .update({ email: currentEmail })
            .eq('person_id', personId)
            .eq('livemode', stripeLivemode);

          if (emailSyncError) {
            console.error('Failed to sync Stripe customer email locally:', emailSyncError);
            throw new Error('Failed to sync Stripe customer email');
          }
        }

        return existing.stripe_customer_id;
      }
    } catch (error) {
      if (isStripeResourceMissing(error)) {
        if (!(await forgetStale())) return null;
      } else {
        throw error;
      }
    }
  }

  if (existing?.stripe_customer_id) {
    console.log(
      `Recreating stale Stripe customer ${existing.stripe_customer_id} for person ${personId}`
    );
  }

  // Create new Stripe customer
  try {
    const stripeCustomer = await stripe.customers.create({
      email: currentEmail,
      metadata: {
        auth_user_id: user.id,
        person_id: personId,
      },
    });

    // Save to stripe_customers table.
    // stripe_customers(person_id, livemode) is UNIQUE — a second concurrent
    // checkout for the same person/mode will hit a 23505 unique violation. In
    // that case, delete the Stripe customer we just created (it would be
    // orphaned) and re-query to return the winning row's stripe_customer_id.
    const { error: insertError } = await supabase.from('stripe_customers').insert({
      person_id: personId,
      stripe_customer_id: stripeCustomer.id,
      livemode: stripeLivemode,
      email: currentEmail,
    });

    if (insertError) {
      await stripe.customers.del(stripeCustomer.id);
      if (insertError.code === '23505') {
        // Another concurrent request won the race — return the existing row.
        const { data: raceWinner } = await supabase
          .from('stripe_customers')
          .select('stripe_customer_id')
          .eq('person_id', personId)
          .eq('livemode', stripeLivemode)
          .single();
        return raceWinner?.stripe_customer_id ?? null;
      }
      console.error('Error saving stripe customer:', insertError);
      return null;
    }

    // Also update exhibitor_profiles if exists
    await supabase
      .from('exhibitor_profiles')
      .update({ stripe_customer_id: stripeCustomer.id })
      .eq('person_id', personId);

    console.log(`Created Stripe customer ${stripeCustomer.id} for person ${personId}`);
    return stripeCustomer.id;
  } catch (error) {
    console.error('Error creating Stripe customer:', error);
    return null;
  }
}

function isStripeResourceMissing(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'resource_missing'
  );
}
