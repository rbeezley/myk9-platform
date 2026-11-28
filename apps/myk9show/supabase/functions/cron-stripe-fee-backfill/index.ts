// Nightly Stripe processing-fee backfill (MYK9-2541), 03:00 UTC via pg_cron
// (20261128191300_myk9_2541_stripe_fee_backfill.sql).
//
// The webhook reads the fee once, when it records the order; when Stripe had not built the
// balance transaction yet the fee is NULL (pending) and the Payouts page excludes the order.
// This job asks Stripe again for those orders (last 30 days, newest first, 50 a night) and
// writes the fee where it is still NULL, resolving the order's alert in the same transaction.
//
// Money-safety: reads Stripe; writes only stripe_orders.stripe_processing_fee_cents where it
// is NULL. No refund, transfer or payout is created. Caller auth via x-function-secret.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import * as Sentry from 'npm:@sentry/deno@10.62.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { createSentryCronClient } from '../_shared/sentryCronClient.ts';
import { lookupProcessingFee } from '../_shared/processingFee.ts';
import { runFeeBackfill, type FeeBackfillCandidate } from './backfillRun.ts';
import { runMonitoredFeeBackfill } from './monitoredRun.ts';
import { parseBackfillRequest } from './request.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cronSecret = Deno.env.get('FEE_BACKFILL_CRON_SECRET');
// Not required at boot: a missing key reaches the operator alert as a config error.
const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY');

const supabase = createClient(supabaseUrl, supabaseServiceKey);
const stripe = stripeSecret
  ? new Stripe(stripeSecret, { appInfo: { name: 'myK9Show', version: '1.0.0' } })
  : null;
const sentryCronClient = createSentryCronClient(Sentry, {
  dsn: Deno.env.get('SENTRY_DSN'),
  environment: Deno.env.get('SENTRY_ENVIRONMENT'),
});

Deno.serve(async req => {
  const now = new Date();
  const request = await parseBackfillRequest(
    req,
    { cronSecret, serviceRoleKey: supabaseServiceKey },
    now
  );
  if (!request.ok) {
    return new Response(JSON.stringify({ error: request.error }), {
      status: request.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return runMonitoredFeeBackfill({
    client: sentryCronClient,
    alert: (subject, html, options) => alertAdmin(subject, html, options),
    work: () =>
      runFeeBackfill(
        {
          resolveSettledAlerts: async note => {
            const { data, error } = await supabase.rpc('resolve_settled_processing_fee_alerts', {
              p_note: note,
            });
            if (error) throw new Error(error.message);
            return Number(data ?? 0);
          },
          listCandidates: async (sinceIso, limit) => {
            const { data, error } = await supabase.rpc('stripe_fee_backfill_candidates', {
              p_since: sinceIso,
              p_limit: limit,
            });
            if (error) throw new Error(error.message);
            return (data ?? []) as FeeBackfillCandidate[];
          },
          lookup: ids =>
            stripe
              ? lookupProcessingFee(stripe, ids)
              : Promise.resolve({ kind: 'config_error', message: 'STRIPE_SECRET_KEY is not set' }),
          recordFee: async (orderId, feeCents, note) => {
            const { data, error } = await supabase.rpc('record_order_processing_fee', {
              p_order_id: orderId,
              p_fee_cents: feeCents,
              p_note: note,
            });
            if (error) throw new Error(error.message);
            const row = (Array.isArray(data) ? data[0] : data) as
              { fee_written: boolean; alerts_resolved: number } | undefined;
            return {
              feeWritten: row?.fee_written === true,
              alertsResolved: Number(row?.alerts_resolved ?? 0),
            };
          },
        },
        { sinceIso: request.sinceIso, now }
      ),
  });
});
