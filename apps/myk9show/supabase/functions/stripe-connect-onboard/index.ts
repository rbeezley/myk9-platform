import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { requireStripeLivemode } from '../_shared/stripeMode.ts';
import { stepUpRefusal } from '../_shared/stepUpReauth.ts';
import { classifyOnboardError } from './classifyOnboardError.ts';
import { findOrCreateClubStripeAccount } from './clubStripeAccount.ts';
import { createClubAccount, StripeV2Error } from './createClubAccount.ts';
import { decideOnboardAuthorization } from './onboardAuthorization.ts';
import { parseOnboardRequest } from './onboardRequest.ts';
import { corsHeaders as buildCorsHeaders, MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { corsResponse } from '../_shared/http/requestHelpers.ts';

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

/** Build an absolute URL on the request's (allowed) origin from an app-relative path. */
function buildRedirectUrl(requestOrigin: string | null, path: string): string | null {
  const origin = requestOrigin && MYK9SHOW_ORIGINS.includes(requestOrigin) ? requestOrigin : null;
  if (!origin) return null;
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  return `${origin}${path}`;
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
    const { club_id, return_path, has_ein } = parsedBody.value;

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

    // Reuse the club's existing account or create one (MYK9-2445: a failed
    // lookup never creates a second account; a 23505 insert race uses the saved row).
    // New accounts are Accounts v2 recipients with what the app knows pre-filled
    // (MYK9-1955, MYK9-1954; see clubAccountParams.ts). Accounts made before that
    // (v1 Express) keep working: everything below this call is the v1 API, which
    // accepts either.
    const account = await findOrCreateClubStripeAccount({
      findExisting: () =>
        supabase
          .from('club_stripe_accounts')
          .select('stripe_account_id')
          .eq('club_id', club_id)
          .eq('livemode', stripeLivemode)
          .maybeSingle(),
      createAccount: async () => {
        // Pre-fill only: a failed club read sends no name or website, and Stripe asks for them.
        const { data: club, error: clubError } = await supabase
          .from('clubs')
          .select('name, website')
          .eq('id', club_id)
          .maybeSingle();
        if (clubError) console.error(`[club ${club_id}] club read for pre-fill failed:`, clubError);
        try {
          return await createClubAccount(
            { secretKey: stripeSecret, fetch },
            {
              clubId: club_id,
              clubName: club?.name ?? null,
              clubWebsite: club?.website ?? null,
              contactEmail: user.email ?? '',
              hasEin: has_ein,
            },
            crypto.randomUUID()
          );
        } catch (error) {
          if (error instanceof StripeV2Error) {
            console.error(
              `[club ${club_id}] Stripe v2 create refused:`,
              error.statusCode,
              error.code
            );
          }
          throw error;
        }
      },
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
