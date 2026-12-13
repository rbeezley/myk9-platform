// The club's payout bank after set-up (MYK9-1984): read its name and last four digits, or
// open the club's Stripe Express dashboard to change it.
//
// The app never holds bank numbers. `details` reads Stripe on each request and returns only
// the bank's name, the last four digits and the account's email (bankSummary.ts). `change`
// asks Stripe for a one-time login link (https://docs.stripe.com/api/accounts/login_link);
// Stripe then sends a code to the phone or email of whoever set the account up, so a second
// club admin without that phone is told so on the card, not here.
//
// Only this club's own admins (MYK9-2542: a site admin who is not the club's admin is
// refused, as in stripe-connect-onboard). `change` needs a password confirmed in the last
// five minutes (MYK9-1208), like connecting: whoever follows the link can redirect every
// payout. Reading needs none.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { requireStripeLivemode } from '../_shared/stripeMode.ts';
import { stepUpRefusal } from '../_shared/stepUpReauth.ts';
import { corsHeaders as buildCorsHeaders, MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { corsResponse } from '../_shared/http/requestHelpers.ts';
import { parseBankRequest } from './bankRequest.ts';
import { decideBankAuthorization } from './bankAuthorization.ts';
import { summarizeClubBank } from './bankSummary.ts';
import { classifyBankError } from './classifyBankError.ts';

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

Deno.serve(async req => {
  const corsHeaders = buildCorsHeaders(req, MYK9SHOW_ORIGINS);

  try {
    if (req.method === 'OPTIONS') {
      return corsResponse(corsHeaders, {}, 204);
    }
    if (req.method !== 'POST') {
      return corsResponse(corsHeaders, { error: 'Method not allowed' }, 405);
    }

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

    const parsedBody = parseBankRequest(await req.text());
    if (!parsedBody.ok) {
      return corsResponse(corsHeaders, { error: parsedBody.error }, 400);
    }
    const { club_id, action } = parsedBody.value;

    // The canonical SQL predicate, evaluated AS THE CALLER so auth.uid() resolves to them.
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: isClubAdmin, error: clubAdminError } = await userClient.rpc('is_club_admin', {
      check_club_id: club_id,
    });
    if (clubAdminError) console.error('Authorization check failed:', clubAdminError);
    const authorization = decideBankAuthorization(isClubAdmin, clubAdminError);
    if (!authorization.ok) {
      return corsResponse(corsHeaders, { error: authorization.error }, authorization.status);
    }

    // After the authorization check (a stranger still reads "not authorized"), before the
    // account lookup and any Stripe call. Only the link into the dashboard is gated.
    if (action === 'change') {
      const stepUp = stepUpRefusal(authHeader);
      if (stepUp) return corsResponse(corsHeaders, stepUp.body, stepUp.status);
    }

    const { data: row, error: rowError } = await supabase
      .from('club_stripe_accounts')
      .select('stripe_account_id, onboarding_complete')
      .eq('club_id', club_id)
      .eq('livemode', stripeLivemode)
      .maybeSingle();
    if (rowError) {
      console.error(`[club ${club_id}] account lookup failed:`, rowError);
      return corsResponse(corsHeaders, { error: 'bank_failed' }, 500);
    }
    // Stripe answers a login link only for a finished set-up; before that the card offers
    // "Finish setting up", which goes through stripe-connect-onboard.
    if (!row || !row.onboarding_complete) {
      return corsResponse(corsHeaders, { error: 'not_connected' }, 409);
    }

    if (action === 'details') {
      const account = await stripe.accounts.retrieve(row.stripe_account_id);
      const summary = summarizeClubBank(account);
      return corsResponse(corsHeaders, {
        destination: summary.destination,
        sign_in_email: summary.signInEmail,
      });
    }

    const loginLink = await stripe.accounts.createLoginLink(row.stripe_account_id);
    console.log(`Dashboard link created for club ${club_id} (${row.stripe_account_id})`);
    return corsResponse(corsHeaders, { url: loginLink.url });
  } catch (error: unknown) {
    // Log the detail (Stripe messages embed account ids); return only a safe code.
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('stripe-connect-bank error:', message);
    return corsResponse(corsHeaders, { error: classifyBankError(error) }, 500);
  }
});
