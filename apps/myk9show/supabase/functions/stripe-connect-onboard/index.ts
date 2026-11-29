import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { requireStripeLivemode } from '../_shared/stripeMode.ts';
import { stepUpRefusal } from '../_shared/stepUpReauth.ts';
import { classifyOnboardError } from './classifyOnboardError.ts';
import { findOrCreateClubStripeAccount } from './clubStripeAccount.ts';
import { decideOnboardAuthorization } from './onboardAuthorization.ts';
import { parseOnboardRequest } from './onboardRequest.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY')!;

if (!supabaseUrl || !supabaseServiceKey || !supabaseAnonKey || !stripeSecret) {
  throw new Error('Missing required environment variables');
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);
const stripe = new Stripe(stripeSecret, {
  appInfo: { name: 'myK9Show', version: '1.0.0' },
});
// Fails closed at boot on a key whose mode is unknown (MYK9-2187).
const stripeLivemode = requireStripeLivemode(stripeSecret);

// CORS configuration — same origins as stripe-checkout / stripe-customer-portal
const ALLOWED_ORIGINS = [
  'https://myk9show.com',
  'https://www.myk9show.com',
  'https://app.myk9show.com',
  'https://myk9-platform-myk9show.vercel.app',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5173',
];

function getCorsHeaders(requestOrigin: string | null): Record<string, string> {
  const origin =
    requestOrigin && ALLOWED_ORIGINS.includes(requestOrigin) ? requestOrigin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}

function corsResponse(
  corsHeaders: Record<string, string>,
  body: string | object | null,
  status = 200
) {
  if (status === 204) {
    return new Response(null, { status, headers: corsHeaders });
  }
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Build an absolute URL on the request's (allowed) origin from an app-relative path. */
function buildRedirectUrl(requestOrigin: string | null, path: string): string | null {
  const origin = requestOrigin && ALLOWED_ORIGINS.includes(requestOrigin) ? requestOrigin : null;
  if (!origin) return null;
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  return `${origin}${path}`;
}

Deno.serve(async req => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'));

  try {
    if (req.method === 'OPTIONS') {
      return corsResponse(corsHeaders, {}, 204);
    }
    if (req.method !== 'POST') {
      return corsResponse(corsHeaders, { error: 'Method not allowed' }, 405);
    }

    // Authenticate the caller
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

    const parsedBody = parseOnboardRequest(await req.text());
    if (!parsedBody.ok) {
      return corsResponse(corsHeaders, { error: parsedBody.error }, 400);
    }
    const { club_id, return_path } = parsedBody.value;

    // Verify the caller is a club admin for this club using the canonical SQL
    // predicate, evaluated AS THE CALLER so auth.uid() resolves to them. This
    // avoids re-implementing RBAC against user_roles, whose column shape has two
    // generations in this schema (migrations 009 vs 163). A site admin who is not
    // this club's admin is refused (MYK9-2542): bank set-up stays with club admins.
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: isClubAdmin, error: clubAdminError } = await userClient.rpc('is_club_admin', {
      check_club_id: club_id,
    });
    if (clubAdminError) console.error('Authorization check failed:', clubAdminError);
    const authorization = decideOnboardAuthorization(isClubAdmin, clubAdminError);
    if (!authorization.ok) {
      return corsResponse(corsHeaders, { error: authorization.error }, authorization.status);
    }

    // MYK9-1393: whoever completes this link sets the bank account every one of the club's
    // payouts goes to, so it needs a password confirmed in the last five minutes (MYK9-1208).
    // After the authorization check (a stranger still reads "not authorized"), before the
    // account lookup and any Stripe call.
    const stepUp = stepUpRefusal(authHeader);
    if (stepUp) return corsResponse(corsHeaders, stepUp.body, stepUp.status);

    // Redirect URLs must land back on an allowed origin
    const requestOrigin = req.headers.get('origin');
    const returnUrl = buildRedirectUrl(requestOrigin, `${return_path}?connect=return`);
    const refreshUrl = buildRedirectUrl(requestOrigin, `${return_path}?connect=refresh`);
    if (!returnUrl || !refreshUrl) {
      return corsResponse(corsHeaders, { error: 'Invalid return path or origin' }, 400);
    }

    // Reuse the club's existing Express account or create one (MYK9-2445: a failed
    // lookup never creates a second account; a 23505 insert race uses the saved row).
    // TODO (pre-launch): Stripe now recommends Accounts v2 (controller-based)
    // instead of type:'express' for new Connect integrations. Migration path:
    // drop `type` and pass `controller: { stripe_dashboard: { type: 'express' },
    // fees: { payer: 'application' }, losses: { payments: 'application' } }`.
    // Express accounts created here still work but are considered legacy.
    // Migrate before opening club onboarding to real users.
    //
    // Stripe rejects transfers-only capability requests for Express
    // (capabilities_cannot_have_transfers_without_card_payments_unless_payee);
    // both must be requested even though clubs never take card payments.
    const account = await findOrCreateClubStripeAccount({
      findExisting: () =>
        supabase
          .from('club_stripe_accounts')
          .select('stripe_account_id')
          .eq('club_id', club_id)
          .eq('livemode', stripeLivemode)
          .maybeSingle(),
      createAccount: async () =>
        (
          await stripe.accounts.create({
            type: 'express',
            country: 'US',
            capabilities: {
              card_payments: { requested: true },
              transfers: { requested: true },
            },
            metadata: { club_id },
          })
        ).id,
      insertRow: stripeAccountId =>
        supabase.from('club_stripe_accounts').insert({
          club_id,
          stripe_account_id: stripeAccountId,
          livemode: stripeLivemode,
        }),
      deleteAccount: async stripeAccountId => {
        await stripe.accounts.del(stripeAccountId);
      },
      logError: (message, detail) => console.error(`[club ${club_id}] ${message}`, detail ?? ''),
    });
    if (!account.ok) {
      const error =
        account.reason === 'lookup_failed'
          ? 'Could not read payment account'
          : 'Failed to save payment account';
      return corsResponse(corsHeaders, { error }, 500);
    }
    const stripeAccountId = account.stripeAccountId;

    const accountLink = await stripe.accountLinks.create({
      account: stripeAccountId,
      refresh_url: refreshUrl,
      return_url: returnUrl,
      type: 'account_onboarding',
    });

    console.log(`Onboarding link created for club ${club_id} (${stripeAccountId})`);
    return corsResponse(corsHeaders, { url: accountLink.url });
  } catch (error: unknown) {
    // MP-20 (as stripe-refund-entry): log the detail (Stripe SDK messages embed
    // account ids and internal phrasing) but return a safe error code to the caller.
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('stripe-connect-onboard error:', message);
    // The client maps these codes to its own copy; never raw Stripe text.
    return corsResponse(corsHeaders, { error: classifyOnboardError(error) }, 500);
  }
});
