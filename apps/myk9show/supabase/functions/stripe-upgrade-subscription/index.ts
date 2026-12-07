import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { parsePremiumPriceIds } from '../_shared/premiumPrices.ts';
import { requireStripeLivemode } from '../_shared/stripeMode.ts';
import { verifySubscriptionOwnership } from './subscriptionOwnership.ts';
import { corsHeaders as buildCorsHeaders, MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { corsResponse } from '../_shared/http/requestHelpers.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY')!;

if (!supabaseUrl || !supabaseServiceKey || !stripeSecret) {
  throw new Error('Missing required environment variables');
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);
const stripe = new Stripe(stripeSecret, {
  appInfo: { name: 'myK9Show', version: '1.0.0' },
});
// Fails closed at boot on a key whose mode is unknown (MYK9-2187).
const stripeLivemode = requireStripeLivemode(stripeSecret);

// Valid price IDs — every configured premium price (PREMIUM_PRICE_IDS secret;
// sandbox + live + annual coexist) with the original live ids as fallback.
const VALID_PRICE_IDS = new Set(
  parsePremiumPriceIds(Deno.env.get('PREMIUM_PRICE_IDS'), [
    'price_1RHz4VAtHgBcw875bF7McPNd', // legacy "excellent" — now premium
    'price_1RHz3bAtHgBcw875o2gdNaYW', // premium (exhibitors)
  ])
);

interface UpgradeRequest {
  subscriptionId: string; // Stripe subscription ID (sub_xxx)
  newPlanId: string; // Stripe price ID
}

Deno.serve(async req => {
  const corsHeaders = buildCorsHeaders(req, MYK9SHOW_ORIGINS);

  try {
    if (req.method === 'OPTIONS') {
      return corsResponse(corsHeaders, {}, 204);
    }

    if (req.method !== 'POST') {
      return corsResponse(corsHeaders, { error: 'Method not allowed' }, 405);
    }

    // Authenticate user
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return corsResponse(corsHeaders, { error: 'Missing Authorization header' }, 401);
    }

    const token = authHeader.replace('Bearer ', '');
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token);

    if (authError || !user) {
      console.error('Authentication failed:', authError);
      return corsResponse(corsHeaders, { error: 'Authentication failed' }, 401);
    }

    // Parse request
    let body: UpgradeRequest | null;
    try {
      body = await req.json();
    } catch {
      return corsResponse(corsHeaders, { error: 'Invalid JSON body' }, 400);
    }
    if (!body || typeof body !== 'object') {
      return corsResponse(corsHeaders, { error: 'Invalid JSON body' }, 400);
    }
    const { subscriptionId, newPlanId } = body;

    if (!subscriptionId || !newPlanId) {
      return corsResponse(
        corsHeaders,
        { error: 'Missing required parameters: subscriptionId, newPlanId' },
        400
      );
    }

    // Validate price ID against allowlist
    if (!VALID_PRICE_IDS.has(newPlanId)) {
      return corsResponse(corsHeaders, { error: 'Invalid plan' }, 400);
    }

    // Look up subscription and verify ownership, scoped to this key's Stripe mode
    const ownership = await verifySubscriptionOwnership(supabase, {
      subscriptionId,
      authUserId: user.id,
      stripeLivemode,
    });

    if (!ownership.ok) {
      return corsResponse(corsHeaders, { error: ownership.error }, ownership.status);
    }

    // Retrieve Stripe subscription to get the current item ID
    const stripeSubscription = await stripe.subscriptions.retrieve(subscriptionId);
    const currentItem = stripeSubscription.items.data[0];

    if (!currentItem) {
      return corsResponse(corsHeaders, { error: 'Subscription has no items' }, 400);
    }

    // Update subscription with new price (prorated immediately)
    await stripe.subscriptions.update(subscriptionId, {
      items: [
        {
          id: currentItem.id,
          price: newPlanId,
        },
      ],
      proration_behavior: 'create_prorations',
    });

    // The stripe-webhook handler will process the customer.subscription.updated
    // event and sync the new plan to stripe_subscriptions + exhibitor_profiles

    return corsResponse(corsHeaders, { success: true });
  } catch (error: unknown) {
    // MP-20: log the detail (Stripe SDK messages embed customer/subscription
    // ids and internal phrasing) but return a generic body to the caller.
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('stripe-upgrade-subscription error:', message);
    return corsResponse(corsHeaders, { error: 'request_failed' }, 500);
  }
});
