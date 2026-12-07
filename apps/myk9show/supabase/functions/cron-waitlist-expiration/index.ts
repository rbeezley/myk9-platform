/**
 * Waitlist Expiration Cron Job
 *
 * Runs every 15 minutes to:
 * 1. Expire waitlist offers that have passed their deadline
 * 2. Offer free spots to the next dog in line, in shows whose secretary left
 *    automatic offers on (offerStep.ts: one guarded database transaction per
 *    class, MYK9-1003), in the
 *    same run as the expiry that freed them
 * 3. Send notification emails
 *
 * Trigger: Supabase cron or external scheduler (e.g., cron-job.org)
 * URL: POST /functions/v1/cron-waitlist-expiration
 * Auth: Requires CRON_SECRET header for security
 */

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import * as Sentry from 'npm:@sentry/deno@10.62.0';
import { createSentryCronClient } from '../_shared/sentryCronClient.ts';
import { alertAdmin, resolveOperatorAlerts } from '../_shared/alertAdmin.ts';
import { findExpiredOffers, runMonitoredWaitlistCron } from './cronOutcome.ts';
import { queueMissedExpiryNotices } from './expiryNoticeSweep.ts';
import { runWaitlistOfferStep } from './offerStep.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import {
  expireWaitlistOffer,
  type WaitlistExpirationStripe,
  type WaitlistExpirationSupabase,
} from '../_shared/waitlistExpiration.ts';
import {
  dispatchQueuedWaitlistEvents,
  processHalfwayReminders,
  retryWaitlistNotificationEvents,
} from '../_shared/waitlistNotificationDispatch.ts';
import { corsHeaders as buildCorsHeaders, MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { secretMatches } from '../_shared/http/secretMatches.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cronSecret = Deno.env.get('CRON_SECRET');
const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY');
const pushWebhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET');

const supabase = createClient(supabaseUrl, supabaseServiceKey);
const stripe = stripeSecret
  ? new Stripe(stripeSecret, {
      appInfo: { name: 'myK9Show', version: '1.0.0' },
    })
  : null;
const waitlistStripe = stripe as WaitlistExpirationStripe | null;
const sentryCronClient = createSentryCronClient(Sentry, {
  dsn: Deno.env.get('SENTRY_DSN'),
  environment: Deno.env.get('SENTRY_ENVIRONMENT'),
});

// The cron caller sends only these headers; keep the preflight answer to them.
const CRON_ALLOWED_HEADERS = ['Content-Type', 'Authorization'];

Deno.serve(async req => {
  const corsHeaders = buildCorsHeaders(req, MYK9SHOW_ORIGINS, CRON_ALLOWED_HEADERS);

  // Handle CORS
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // Verify cron secret for security
  const authHeader = req.headers.get('Authorization');
  const providedSecret = authHeader?.replace('Bearer ', '') ?? null;

  if (!(await secretMatches(providedSecret, cronSecret))) {
    console.error('Unauthorized cron request');
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  console.log(`[${new Date().toISOString()}] Running waitlist expiration cron`);

  return runMonitoredWaitlistCron({
    client: sentryCronClient,
    alert: alertAdmin,
    resolveAlerts: resolveOperatorAlerts,
    headers: corsHeaders,
    work: async () => {
      const results = {
        expiredOffers: 0,
        newOffers: 0,
        skippedPaidOffers: 0,
        skippedMailInOffers: 0,
        remindersSent: 0,
        expiryNoticesSent: 0,
        retriedNotifications: 0,
        errors: [] as string[],
        notificationErrors: [] as string[],
      };

      // Step 1: Find and expire offers past their deadline
      const expiredOffers = await findExpiredOffers(
        supabase,
        new Date().toISOString(),
        results.errors
      );

      // Process each expired offer
      for (const offer of expiredOffers || []) {
        try {
          if (offer.joined_via === 'mail_in') {
            results.skippedMailInOffers++;
            continue;
          }

          const expired = await expireWaitlistOffer({
            supabase: supabase as WaitlistExpirationSupabase,
            stripe: waitlistStripe,
            offer,
            nowIso: new Date().toISOString(),
          });
          if (expired === 'paid') {
            console.log(`Offer ${offer.id} has a completed payment; leaving it for reconciliation`);
            results.skippedPaidOffers++;
            continue;
          }
          if (expired === 'error') {
            results.errors.push(`Expire ${offer.id}: failed`);
            continue;
          }

          results.expiredOffers++;
          console.log(`Expired offer ${offer.id} for class ${offer.class_id}`);
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : 'Unknown error';
          results.errors.push(`Process ${offer.id}: ${errorMessage}`);
        }
      }

      // Queue the exhibitor's expiry notice for every offer that has none, the ones
      // expired above and any an earlier run could not queue (MYK9-2608).
      const queuedExpiryNotices = await queueMissedExpiryNotices(supabase, results.errors);

      // Offer every free spot, including the ones the expiries above just freed
      // (no skipped tick), and spots opened by withdrawals or pulls.
      await runWaitlistOfferStep(supabase, results);

      // Delivery is intentionally after expiry/cascade state work. Provider latency must never
      // prevent an overdue offer from expiring or the next exhibitor from being promoted.
      const expiryDelivery = await dispatchQueuedWaitlistEvents({
        events: queuedExpiryNotices,
        supabaseUrl,
        pushWebhookSecret,
      });
      results.expiryNoticesSent = expiryDelivery.dispatched;
      results.notificationErrors.push(...expiryDelivery.errors);

      const reminderResult = await processHalfwayReminders({
        supabase,
        supabaseUrl,
        pushWebhookSecret,
        now: new Date(),
      });
      results.remindersSent = reminderResult.sent;
      results.skippedMailInOffers += reminderResult.skippedMailIn;
      results.notificationErrors.push(...reminderResult.errors);

      const retryResult = await retryWaitlistNotificationEvents({
        supabase,
        supabaseUrl,
        pushWebhookSecret,
      });
      results.retriedNotifications = retryResult.dispatched;
      results.notificationErrors.push(...retryResult.errors);

      console.log(
        `[${new Date().toISOString()}] Cron complete: ${results.expiredOffers} expired, ${results.newOffers} new offers`
      );

      return results;
    },
  });
});
