import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { calculatePlatformFeeCents, resolvePlatformFeeRates } from '../_shared/platformFee.ts';
import {
  findUnpricedLines,
  NO_ENTRY_FEE_CODE,
  NO_ENTRY_FEE_MESSAGE,
  priceExistingEntryCents,
} from '../_shared/cartItemPricing.ts';
import { showTimeZoneFromTrials, type ShowTrialZoneRow } from '../_shared/showTimeZone.ts';
import { buildEntryPaymentLinkSession } from '../_shared/entryPaymentLink.ts';
import { MAX_ENTRIES_PER_PAYMENT_LINK } from '../_shared/entryIdsMetadata.ts';
import { requireStripeLivemode } from '../_shared/stripeMode.ts';
import { clubPayoutsRefusal, type ClubAccountLookup } from '../_shared/clubPayoutsGate.ts';
import {
  WITHDRAWAL_DISCLOSURE_SELECT,
  withdrawalDisclosureForShowRow,
} from '../_shared/withdrawalPolicy.ts';
import { INACTIVE_ENTRY_STATUSES } from '../_shared/entryPaymentReconcile.ts';
import { markPriorLinkExpired, PRIOR_LINK_NOT_CLOSED_MESSAGE } from './priorLinkExpiry.ts';
import { withShowLinkLock } from './showLinkLock.ts';
import { cardPageRefusal, refuseLinkOverFormDue } from './formDueRefusal.ts';
import { CardPageRefusedError, openReservedCardPage } from '../_shared/cardPageReservation.ts';
import { getOrCreateStripeCustomer } from '../_shared/stripeCustomer.ts';
import {
  CLAIMANT_UNRESOLVED_MESSAGE,
  claimSessionFields,
  waitlistClaimant,
  type ClaimCustomerDeps,
  type ClaimExhibitorRow,
  type OfferExhibitorRow,
} from './claimCustomer.ts';
import { corsHeaders as buildCorsHeaders, MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { corsResponse, readJsonBody } from '../_shared/http/requestHelpers.ts';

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

// Stripe Checkout Sessions live at most 24h (min 30 min). A secretary's "pay
// within N days" intent is tracked by the entry's own deadline, NOT the link —
// an expired link is re-requested (Task 4 Step 5). 23h stays safely under the
// cap (an exact 24h computed before the network hop can be rejected, same
// lesson as the 30-min floor in stripe-checkout).
const LINK_LIFETIME_SECONDS = 23 * 60 * 60;
const PAYMENT_LINK_NOT_CREATED_MESSAGE = 'Could not create the payment link. Please try again.';
// MYK9-2939: written out (not built from MAX_ENTRIES_PER_PAYMENT_LINK) so the dialog's message
// map, pinned to this source, keeps matching.
const TOO_MANY_ENTRIES_MESSAGE =
  'One payment link can cover up to 99 class entries. Choose fewer entries and ask for the rest in a second link.';

/** Prevent open-redirect: success/cancel must point at one of our origins. */
function isAllowedRedirectUrl(url: string): boolean {
  try {
    return MYK9SHOW_ORIGINS.includes(new URL(url).origin);
  } catch {
    return false;
  }
}

interface PaymentLinkRequest {
  entry_ids: string[];
  success_url: string;
  cancel_url: string;
}

interface EntryRow {
  id: string;
  payment_status: string | null;
  entry_status: string | null;
  /** MYK9-879: the junior fee was charged on the exhibitor's declaration. */
  /** The fee FROZEN at entry creation (DECIMAL dollars); the link charges it. */
  entry_fee: number | string | null;
  junior_fee_declared: boolean | null;
  /** MYK9-878: a secretary charged the junior fee at the desk. */
  junior_fee_override_by: string | null;
  dog: { call_name: string | null } | null;
  class: { name: string | null; entry_fee: number | string | null } | null;
  show: {
    id: string;
    club_id: string | null;
    name: string | null;
    organization: string | null;
    pre_entry_fee: number | string | null;
    day_of_show_fee: number | string | null;
    junior_handler_fee: number | string | null;
    start_date: string | null;
    /** MYK9-3098: the early-entry discount's last day; the day-of price starts after it. */
    early_discount_ends_on: string | null;
    /** MYK9-1198: the show's trials carry its zone, which decides the day-of tier. */
    trials: ShowTrialZoneRow[] | null;
  } | null;
}

interface OfferedWaitlistRow {
  promoted_entry_id: string | null;
}

const claimCustomerDeps: ClaimCustomerDeps = {
  readOfferExhibitors: async entryIds => {
    const { data, error } = await supabase
      .from('waitlist_entries')
      .select('promoted_entry_id, exhibitor_id')
      .in('promoted_entry_id', entryIds)
      // Only the live offer names the payer, as the exhibitor's own claim gate above.
      .eq('status', 'offered')
      .gt('offer_expires_at', new Date().toISOString());
    if (error) throw new Error(`waitlist offers unreadable: ${error.message}`);
    return (data ?? []) as OfferExhibitorRow[];
  },
  readExhibitor: async exhibitorId => {
    const { data, error } = await supabase
      .from('exhibitor_profiles')
      .select('auth_user_id, person_id')
      .eq('id', exhibitorId)
      .maybeSingle();
    if (error) throw new Error(`exhibitor profile unreadable: ${error.message}`);
    return (data as ClaimExhibitorRow | null) ?? null;
  },
  readAuthEmail: async authUserId => {
    const { data, error } = await supabase.auth.admin.getUserById(authUserId);
    if (error) console.error('Could not read the claimant sign-in email:', error.message);
    return data?.user?.email ?? null;
  },
  getOrCreateCustomer: (user, personId) =>
    getOrCreateStripeCustomer({ supabase, stripe, livemode: stripeLivemode }, user, personId),
  readCustomerRowId: async stripeCustomerId => {
    const { data, error } = await supabase
      .from('stripe_customers')
      .select('id')
      .eq('stripe_customer_id', stripeCustomerId)
      .eq('livemode', stripeLivemode)
      .maybeSingle();
    if (error) throw new Error(`stripe customer unreadable: ${error.message}`);
    return (data?.id as string | undefined) ?? null;
  },
};

Deno.serve(async req => {
  const corsHeaders = buildCorsHeaders(req, MYK9SHOW_ORIGINS);

  try {
    if (req.method === 'OPTIONS') return corsResponse(corsHeaders, {}, 204);
    if (req.method !== 'POST')
      return corsResponse(corsHeaders, { error: 'Method not allowed' }, 405);

    // Authenticate the caller: the secretary/admin issuing the link, or the
    // exhibitor claiming their own waitlist offer. There is no service-to-service
    // path (MYK9-1394): every request carries a user JWT and passes the role check.
    const authHeader = req.headers.get('Authorization');
    if (!authHeader)
      return corsResponse(corsHeaders, { error: 'Missing Authorization header' }, 401);
    const token = authHeader.replace('Bearer ', '');
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token);
    if (authError || !user) {
      console.error('Authentication failed:', authError);
      return corsResponse(corsHeaders, { error: 'Authentication failed' }, 401);
    }
    const userId = user.id;

    const parsed = await readJsonBody<PaymentLinkRequest>(req, corsHeaders);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const { entry_ids, success_url, cancel_url } = body;
    if (!Array.isArray(entry_ids) || entry_ids.length === 0) {
      return corsResponse(corsHeaders, { error: 'Missing required parameter: entry_ids' }, 400);
    }
    if (entry_ids.length > MAX_ENTRIES_PER_PAYMENT_LINK) {
      // MYK9-2939: Stripe Checkout takes at most 100 line items, one of them the service fee.
      return corsResponse(corsHeaders, { error: TOO_MANY_ENTRIES_MESSAGE }, 400);
    }
    if (!success_url || !cancel_url) {
      return corsResponse(
        corsHeaders,
        { error: 'Missing required parameters: success_url, cancel_url' },
        400
      );
    }
    // The link is shareable to an unauthenticated payer — the redirect targets
    // must be public-safe routes (Task 3a). Open-redirect guard here.
    if (!isAllowedRedirectUrl(success_url) || !isAllowedRedirectUrl(cancel_url)) {
      return corsResponse(corsHeaders, { error: 'Invalid redirect URL' }, 400);
    }

    // Load the entries with everything needed to price authoritatively.
    const { data: entriesData, error: entriesError } = await supabase
      .from('entries')
      .select(
        `
        id,
        payment_status,
        entry_status,
        entry_fee,
        junior_fee_declared,
        junior_fee_override_by,
        dog:dog_id(call_name),
        class:class_id(name, entry_fee),
        show:show_id(id, club_id, name, organization, pre_entry_fee, day_of_show_fee, junior_handler_fee, start_date, early_discount_ends_on, trials(id, date, timezone))
      `
      )
      .in('id', entry_ids);

    if (entriesError) {
      console.error('Entry lookup failed:', entriesError);
      return corsResponse(corsHeaders, { error: 'Could not load entries' }, 500);
    }
    const entries = (entriesData ?? []) as unknown as EntryRow[];
    if (entries.length !== entry_ids.length) {
      return corsResponse(corsHeaders, { error: 'One or more entries were not found' }, 404);
    }

    // One link, one show — keeps authz + the club payout account unambiguous.
    const showIds = new Set(entries.map(e => e.show?.id).filter(Boolean));
    if (showIds.size !== 1 || !entries[0].show) {
      return corsResponse(corsHeaders, { error: 'All entries must belong to the same show' }, 400);
    }
    const show = entries[0].show;

    // Authorize AS THE CALLER via the canonical SQL predicates (mirror
    // stripe-refund-entry): show-scoped secretary, the club's admin, or site
    // admin. No club → no club-admin path (is_club_admin(NULL) = any club).
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const [secretaryRes, clubAdminRes, siteAdminRes] = await Promise.all([
      userClient.rpc('is_show_secretary', { check_show_id: show.id }),
      show.club_id
        ? userClient.rpc('is_club_admin', { check_club_id: show.club_id })
        : Promise.resolve({ data: false }),
      userClient.rpc('is_site_admin'),
    ]);
    const authorized =
      secretaryRes.data === true || clubAdminRes.data === true || siteAdminRes.data === true;
    if (!authorized) {
      // An exhibitor may claim only their own active promotion. This is a
      // deliberately narrow fallback, not generic entry-owner checkout:
      // every requested entry must match an unexpired offered row owned by
      // the caller's exhibitor profile.
      const { data: exhibitorProfile, error: exhibitorError } = await supabase
        .from('exhibitor_profiles')
        .select('id')
        .eq('auth_user_id', userId)
        .maybeSingle();
      if (exhibitorError) {
        console.error('Could not load exhibitor profile for waitlist payment:', exhibitorError);
        return corsResponse(corsHeaders, { error: 'Could not verify this waitlist offer' }, 500);
      }
      if (!exhibitorProfile) {
        return corsResponse(
          corsHeaders,
          { error: 'Not authorized to request payment for this show' },
          403
        );
      }

      const { data: activeOffers, error: offersError } = await supabase
        .from('waitlist_entries')
        .select('promoted_entry_id')
        .in('promoted_entry_id', entry_ids)
        .eq('exhibitor_id', exhibitorProfile.id)
        .eq('status', 'offered')
        .gt('offer_expires_at', new Date().toISOString());
      if (offersError) {
        console.error('Could not load active waitlist offers:', offersError);
        return corsResponse(corsHeaders, { error: 'Could not verify this waitlist offer' }, 500);
      }

      const activeOfferEntryIds = new Set(
        ((activeOffers ?? []) as OfferedWaitlistRow[])
          .map(offer => offer.promoted_entry_id)
          .filter((entryId): entryId is string => Boolean(entryId))
      );
      if (activeOfferEntryIds.size !== entry_ids.length) {
        return corsResponse(
          corsHeaders,
          {
            error: 'Not authorized to request payment for these waitlist offers',
          },
          403
        );
      }
    }

    // The club must be able to receive online entry fees (the charge lands in
    // the platform account and is transferred out by cron-process-payouts; no
    // payout account = the money would be stuck).
    if (!show.club_id) {
      return corsResponse(
        corsHeaders,
        { error: 'This show is not linked to a club payment account.' },
        403
      );
    }
    // MYK9-2193: a failed read answers "try again", never the payouts-off 403.
    const clubAccountLookup: ClubAccountLookup = await supabase
      .from('club_stripe_accounts')
      .select('payouts_enabled')
      .eq('club_id', show.club_id)
      .eq('livemode', stripeLivemode)
      .maybeSingle();
    const clubAccountRefusal = clubPayoutsRefusal(clubAccountLookup);
    if (clubAccountRefusal) {
      if (clubAccountLookup.error) {
        console.error('Club payment account lookup failed:', clubAccountLookup.error);
      }
      return corsResponse(
        corsHeaders,
        { error: clubAccountRefusal.error },
        clubAccountRefusal.status
      );
    }

    // Only unpaid entries are requestable. Both channels converge on
    // payment_status='pending' (mail-in sets it; waitlist promotion takes the
    // column default), so this one predicate covers both (Task 1 finding).
    const alreadyPaid = entries.filter(e => e.payment_status !== 'pending');
    if (alreadyPaid.length > 0) {
      return corsResponse(
        corsHeaders,
        { error: 'One or more entries are already paid or not awaiting payment' },
        422
      );
    }

    // Don't collect money for an entry that isn't in the show (withdrawn,
    // scratched, rejected, expired) even if its payment is still pending.
    const inactive = entries.filter(e => INACTIVE_ENTRY_STATUSES.has(e.entry_status ?? ''));
    if (inactive.length > 0) {
      return corsResponse(
        corsHeaders,
        { error: 'One or more entries are withdrawn, scratched, or no longer active' },
        422
      );
    }

    // Authoritative fee rates: platform_settings row, else env, else default.
    // Percent + flat per-checkout component + floor (MYK9-197); flat/min default
    // to 0, so a link prices identically to a self-pay cart either way.
    const { data: feeRow, error: feeRowError } = await supabase
      .from('platform_settings')
      .select('platform_fee_percent, platform_fee_flat_cents, platform_fee_min_cents')
      .eq('id', true)
      .maybeSingle();
    if (feeRowError) {
      // NEVER silently swallowed. PostgREST answers an unknown column with 400 /
      // 42703, so if this function is deployed BEFORE migration 20260823140000
      // adds platform_fee_flat_cents and platform_fee_min_cents, every read here
      // fails and the rates fall through to env and then the _shared default.
      // That is invisible without this log, and it charges the DEFAULT percent
      // rather than the configured one for the whole window.
      // DEPLOY ORDER: migration first, then this function.
      console.error(
        `platform_settings read failed (${feeRowError.code ?? 'no code'}): ${feeRowError.message}. ` +
          `Falling back to env/default fee rates — if this is 42703, migration ` +
          `20260823140000 has not been applied and this function must not be live yet.`
      );
    }
    const platformFeeRates = resolvePlatformFeeRates(feeRow, {
      percent: Deno.env.get('PLATFORM_FEE_PERCENT'),
    });

    // Recompute each fee from the authority chain — never trust a client value.
    const nowIso = new Date().toISOString();
    const pricingShow = { ...show, timezone: showTimeZoneFromTrials(show.trials) };
    const linkEntries = entries.map(e => ({
      entryId: e.id,
      // MYK9-879: an existing entry's junior fee was fixed when it was created, so
      // the link reads that stored record; it never re-derives junior status.
      authoritativeFeeCents: priceExistingEntryCents(
        pricingShow,
        e,
        e.class?.entry_fee ?? null,
        nowIso
      ),
      dogName: e.dog?.call_name || 'Dog',
      className: e.class?.name || 'Class',
      showName: show.name || 'Show Entry',
    }));

    // MYK9-1931: zero is never a price. An entry priced $0 cannot be paid online, so
    // no link is made for it and Stripe is never called.
    const unpricedEntries = findUnpricedLines(
      linkEntries.map(e => e.entryId),
      new Map(linkEntries.map(e => [e.entryId, e.authoritativeFeeCents]))
    );
    if (unpricedEntries.length > 0) {
      return corsResponse(
        corsHeaders,
        { error: NO_ENTRY_FEE_MESSAGE, code: NO_ENTRY_FEE_CODE },
        409
      );
    }

    // Resolve the show's policy text so the PAYER sees it on the Stripe page (custom_text):
    // the show's text, else the club's, else the default, then the service-fee sentence
    // (MYK9-1976). The same resolver the app uses, so the payer reads the terms the
    // secretary sees. Done BEFORE any prior link is expired, because a policy too long for
    // the page refuses the request: a payer reads the whole policy or the link is not made,
    // never a cut one. A failed READ (incl. columns not yet migrated) still must not block
    // link generation, so it's try/caught and the link goes out without custom_text.
    let withdrawalPolicyText: string | undefined;
    let withdrawalPolicyTooLong: string | null = null;
    try {
      const { data: policyRow } = await supabase
        .from('shows')
        .select(WITHDRAWAL_DISCLOSURE_SELECT)
        .eq('id', show.id)
        .single();
      if (policyRow) {
        const disclosure = withdrawalDisclosureForShowRow(
          policyRow as unknown as Record<string, unknown>
        );
        if (disclosure.ok) withdrawalPolicyText = disclosure.message;
        else withdrawalPolicyTooLong = disclosure.error;
      }
    } catch (err) {
      console.log(
        'Could not resolve withdrawal policy for custom_text — skipping disclosure:',
        err
      );
    }
    if (withdrawalPolicyTooLong) {
      return corsResponse(corsHeaders, { error: withdrawalPolicyTooLong }, 400);
    }

    // MYK9-2681: a waitlist claim's paid order joins its claimant's entry form. Only the
    // claimant's own request names them on Checkout; a secretary's shareable link stays a
    // guest Checkout and carries the claimant server-side (claimCustomer.ts). A failed
    // lookup is not "no claimant": no link goes out, so its payment cannot lose its owner.
    let claimFields: ReturnType<typeof claimSessionFields>;
    try {
      claimFields = claimSessionFields(
        await waitlistClaimant(claimCustomerDeps, entry_ids),
        userId
      );
    } catch (err) {
      console.error('Could not resolve the waitlist claimant:', err);
      return corsResponse(corsHeaders, { error: CLAIMANT_UNRESOLVED_MESSAGE }, 503);
    }

    // MYK9-2451: from the prior-link read to the new row, hold the show's money
    // lock, so two requests at once cannot each read "no open link" and make one.
    const linked = await withShowLinkLock(supabase, show.id, async (): Promise<Response> => {
      // Re-request safety: expire any prior OPEN links covering these entries so
      // two live links can't both be paid (full handling in Task 3.5 Step 2).
      const { data: priorLinks, error: priorLinksError } = await supabase
        .from('entry_payment_links')
        .select('id, stripe_checkout_session_id')
        .eq('status', 'open')
        .overlaps('entry_ids', entry_ids);
      if (priorLinksError) {
        console.error('Could not load existing payment links:', priorLinksError);
        return corsResponse(
          corsHeaders,
          { error: 'Could not check an existing payment link. Please try again.' },
          503
        );
      }
      for (const prior of priorLinks ?? []) {
        // A prior link that was JUST paid (webhook not yet processed) still reads
        // 'open'. Inspect first: only payment_status='paid' blocks re-request.
        // A completed-but-unpaid async session should be closed locally so the
        // secretary can issue a fresh card-only link.
        let priorStatus: string | null = null;
        let priorPaymentStatus: string | null = null;
        try {
          const priorSession = await stripe.checkout.sessions.retrieve(
            prior.stripe_checkout_session_id
          );
          priorStatus = priorSession.status ?? null;
          priorPaymentStatus = priorSession.payment_status ?? null;
        } catch (err) {
          console.log(`Could not inspect prior session ${prior.stripe_checkout_session_id}:`, err);
          return corsResponse(
            corsHeaders,
            { error: 'Could not verify an existing payment link. Please try again.' },
            503
          );
        }
        const justCompleted =
          'A payment for one of these entries just completed — refresh to see it before requesting again.';
        if (priorPaymentStatus === 'paid') {
          return corsResponse(corsHeaders, { error: justCompleted }, 409);
        }
        if (priorStatus && priorStatus !== 'open') {
          if (!(await markPriorLinkExpired(supabase, prior.id, nowIso))) {
            return corsResponse(corsHeaders, { error: PRIOR_LINK_NOT_CLOSED_MESSAGE }, 500);
          }
          continue;
        }
        if (priorStatus !== 'open') {
          return corsResponse(
            corsHeaders,
            { error: 'Could not verify an existing payment link. Please try again.' },
            503
          );
        }
        try {
          await stripe.checkout.sessions.expire(prior.stripe_checkout_session_id);
        } catch (err) {
          // expire() can fail because the session was paid in the gap between our
          // retrieve and now. Re-check payment_status: if paid, abort and let the
          // webhook reconcile the real payment; if it completed unpaid, close the
          // app-side link so this re-request can proceed.
          let recheckStatus: string | null = null;
          let recheckPaymentStatus: string | null = null;
          try {
            const recheck = await stripe.checkout.sessions.retrieve(
              prior.stripe_checkout_session_id
            );
            recheckStatus = recheck.status ?? null;
            recheckPaymentStatus = recheck.payment_status ?? null;
          } catch (recheckError) {
            console.log(
              `Could not recheck prior session ${prior.stripe_checkout_session_id}:`,
              recheckError
            );
            return corsResponse(
              corsHeaders,
              { error: 'Could not safely replace an existing payment link. Please try again.' },
              503
            );
          }
          if (recheckPaymentStatus === 'paid') {
            return corsResponse(corsHeaders, { error: justCompleted }, 409);
          }
          if (recheckStatus && recheckStatus !== 'open') {
            if (!(await markPriorLinkExpired(supabase, prior.id, nowIso))) {
              return corsResponse(corsHeaders, { error: PRIOR_LINK_NOT_CLOSED_MESSAGE }, 500);
            }
            continue;
          }
          console.log(
            `Could not expire prior session ${prior.stripe_checkout_session_id} — refusing replacement:`,
            err
          );
          return corsResponse(
            corsHeaders,
            { error: 'Could not safely replace an existing payment link. Please try again.' },
            503
          );
        }
        // Only NOW that Stripe has confirmed the session is expired is it safe to
        // mark the link expired — the webhook will never see a paid-but-expired row.
        if (!(await markPriorLinkExpired(supabase, prior.id, nowIso))) {
          return corsResponse(corsHeaders, { error: PRIOR_LINK_NOT_CLOSED_MESSAGE }, 500);
        }
      }

      // MYK9-3758: after the replaced links are closed, so a refusal leaves none of them
      // payable for money the form already holds.
      const cardLines = linkEntries.map(e => ({
        entryId: e.entryId,
        cents: e.authoritativeFeeCents,
      }));
      const overDue = await refuseLinkOverFormDue(supabase, cardLines);
      if (overDue) return corsResponse(corsHeaders, { error: overDue.error }, overDue.status);

      const sessionParams = buildEntryPaymentLinkSession({
        entries: linkEntries,
        platformFeeRates,
        successUrl: success_url,
        cancelUrl: cancel_url,
        expiresAtEpoch: Math.floor(Date.now() / 1000) + LINK_LIFETIME_SECONDS,
        ...(withdrawalPolicyText ? { withdrawalPolicyText } : {}),
        ...claimFields,
      });

      // MYK9-3780: a link or Finish Payment page that already holds this money is closed first.
      let session: Stripe.Checkout.Session;
      try {
        session = await openReservedCardPage(
          { db: supabase, sessions: stripe.checkout.sessions },
          cardLines,
          () =>
            stripe.checkout.sessions.create(
              sessionParams as unknown as Stripe.Checkout.SessionCreateParams
            )
        );
      } catch (err) {
        if (!(err instanceof CardPageRefusedError)) throw err;
        const refusal = cardPageRefusal(err.refusal);
        return corsResponse(corsHeaders, { error: refusal.error }, refusal.status);
      }

      const amountCents = linkEntries.reduce((s, e) => s + e.authoritativeFeeCents, 0);
      const { error: insertError } = await supabase.from('entry_payment_links').insert({
        show_id: show.id,
        entry_ids,
        stripe_checkout_session_id: session.id,
        status: 'open',
        amount_cents: amountCents,
        created_by: userId,
      });
      if (insertError) {
        // Without the persisted row the webhook cannot match a payment to its
        // entries (it would queue a refund), and re-request expiry breaks. Expire
        // the orphaned session and fail rather than hand out an untracked link.
        console.error('Failed to persist entry_payment_links row — expiring session:', insertError);
        try {
          await stripe.checkout.sessions.expire(session.id);
        } catch (expireErr) {
          console.error(`CRITICAL: could not expire orphaned session ${session.id}:`, expireErr);
        }
        return corsResponse(corsHeaders, { error: PAYMENT_LINK_NOT_CREATED_MESSAGE }, 500);
      }

      console.log(
        `Created entry payment link ${session.id} for ${entry_ids.length} entr${
          entry_ids.length === 1 ? 'y' : 'ies'
        } (show ${show.id}) by ${userId}`
      );
      // Return the exact breakdown so the dialog can disclose entry fee + platform
      // fee = total (fee-on-top) without re-deriving fee math on the client.
      const platformFeeCents = calculatePlatformFeeCents(amountCents, platformFeeRates);
      return corsResponse(corsHeaders, {
        url: session.url,
        session_id: session.id,
        subtotal_cents: amountCents,
        platform_fee_cents: platformFeeCents,
        total_cents: amountCents + platformFeeCents,
      });
    });
    if (!linked.ok) {
      return corsResponse(corsHeaders, { error: linked.refusal.error }, linked.refusal.status);
    }
    return linked.value;
  } catch (error: unknown) {
    // MP-20 (as stripe-refund-entry): log the detail (Stripe SDK messages embed
    // session ids and internal phrasing) but return a generic body to the caller.
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('stripe-payment-link error:', message);
    return corsResponse(corsHeaders, { error: PAYMENT_LINK_NOT_CREATED_MESSAGE }, 500);
  }
});
