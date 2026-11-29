// Nightly read-only check of the app's money records against Stripe (MYK9-1957), 03:30 UTC
// via pg_cron (20261129033100_myk9_1957_stripe_nightly_reconcile.sql).
// Plan: docs/plan-stripe-nightly-reconciliation.md.
//
// Compares charges, refunds, transfers and disputes in the platform's current Stripe mode
// and raises one operator alert per difference. cron-health-check reports the stored
// result as the `stripe_reconciliation` check.
//
// Money-safety: reads Stripe and the money tables; writes only its own result and alerts.
// No refund, transfer or payout is created, and no money table is written.
// Caller auth via x-function-secret (pg_cron or a manual curl), never JWT.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import * as Sentry from 'npm:@sentry/deno@10.62.0';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { runWithBestEffortCronCheckIn } from '../_shared/sentryCronCheckIn.ts';
import { createSentryCronClient } from '../_shared/sentryCronClient.ts';
import { stripeKeyMode } from '../_shared/stripeMode.ts';
import { createAppStore } from './appStore.ts';
import { MONITOR_SLUG, runReconcile } from './reconcileRun.ts';
import { createStripeReader } from './stripeReader.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cronSecret = Deno.env.get('STRIPE_RECONCILE_CRON_SECRET');
// Not required at boot: a missing or unknown key is stored as a failed run.
const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY');
const mode = stripeKeyMode(stripeSecret);

const supabase = createClient(supabaseUrl, supabaseServiceKey);
const stripe =
  stripeSecret && mode !== 'unknown'
    ? new Stripe(stripeSecret, { appInfo: { name: 'myK9Show', version: '1.0.0' } })
    : null;
const sentryCronClient = createSentryCronClient(Sentry, {
  dsn: Deno.env.get('SENTRY_DSN'),
  environment: Deno.env.get('SENTRY_ENVIRONMENT'),
});

class ReconcileFailed extends Error {}

// Constant-time secret check: hash both sides so the comparison cost does not depend on
// how many leading bytes match (same as cron-health-check).
async function secretMatches(provided: string | null): Promise<boolean> {
  if (!provided || !cronSecret) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(cronSecret)),
  ]);
  const av = new Uint8Array(a);
  const bv = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < av.length; i++) diff |= av[i] ^ bv[i];
  return diff === 0;
}

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!(await secretMatches(req.headers.get('x-function-secret')))) {
    return new Response('Forbidden', { status: 403 });
  }

  const run = () =>
    runReconcile({
      // No cast: deno check proves the SDK client satisfies ReconcileStripeClient.
      stripe: stripe ? createStripeReader(stripe, mode === 'live') : null,
      mode,
      store: createAppStore(supabase),
      alert: (subject, html, options) => alertAdmin(subject, html, options),
      now: new Date(),
    });

  try {
    const result = await runWithBestEffortCronCheckIn(sentryCronClient, MONITOR_SLUG, async () => {
      const outcome = await run();
      // A failed night reports an error check-in; the result is already stored.
      if (outcome.status === 'fail') throw new ReconcileFailed(outcome.error ?? 'failed');
      return outcome;
    });
    return Response.json({ success: true, result });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return Response.json({ success: false, error: reason }, { status: 500 });
  }
});
