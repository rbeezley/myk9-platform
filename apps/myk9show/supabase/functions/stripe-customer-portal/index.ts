import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { requireStripeLivemode } from '../_shared/stripeMode.ts';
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

interface PortalRequest {
  returnUrl: string;
}

/** Validate that a URL starts with one of our allowed origins (prevents open redirect) */
function isAllowedRedirectUrl(url: string): boolean {
  try {
    return MYK9SHOW_ORIGINS.includes(new URL(url).origin);
  } catch {
    return false;
  }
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
    let body: PortalRequest | null;
    try {
      body = await req.json();
    } catch {
      return corsResponse(corsHeaders, { error: 'Invalid JSON body' }, 400);
    }
    if (!body || typeof body !== 'object') {
      return corsResponse(corsHeaders, { error: 'Invalid JSON body' }, 400);
    }
    const { returnUrl } = body;

    if (!returnUrl) {
      return corsResponse(corsHeaders, { error: 'Missing required parameter: returnUrl' }, 400);
    }

    // Validate return URL against allowed origins (prevent open redirect)
    if (!isAllowedRedirectUrl(returnUrl)) {
      return corsResponse(corsHeaders, { error: 'Invalid return URL origin' }, 400);
    }

    // MP-27: derive the customer from the authenticated user instead of
    // accepting an id in the body — the old flow re-verified ownership, but
    // accepting the id at all was needless attack surface (UUID probing via
    // 404-vs-403).
    const { data: person, error: personError } = await supabase
      .from('people')
      .select('id')
      .eq('auth_user_id', user.id)
      .single();

    if (personError || !person) {
      return corsResponse(corsHeaders, { error: 'Customer not found' }, 404);
    }

    const { data: customer, error: customerError } = await supabase
      .from('stripe_customers')
      .select('stripe_customer_id')
      .eq('person_id', person.id)
      .eq('livemode', stripeLivemode)
      .maybeSingle();

    if (customerError || !customer) {
      return corsResponse(corsHeaders, { error: 'Customer not found' }, 404);
    }

    // Create Stripe Billing Portal session
    const session = await stripe.billingPortal.sessions.create({
      customer: customer.stripe_customer_id,
      return_url: returnUrl,
    });

    return corsResponse(corsHeaders, { url: session.url });
  } catch (error: unknown) {
    // MP-20: log the detail (Stripe SDK messages embed customer/subscription
    // ids and internal phrasing) but return a generic body to the caller.
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('stripe-customer-portal error:', message);
    return corsResponse(corsHeaders, { error: 'request_failed' }, 500);
  }
});
