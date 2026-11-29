// One night of the Stripe processing-fee backfill (MYK9-2541). Deno-free: index.ts wires
// the Supabase RPCs and the Stripe client in; the tests drive it with stubs.
//
// Money-safety: this run reads Stripe and writes only stripe_orders.stripe_processing_fee_cents
// where it is still NULL (record_order_processing_fee). It creates no refund, transfer or
// payout.
import type { ProcessingFeeOutcome } from '../_shared/processingFee.ts';

export const MONITOR_SLUG = 'cron-stripe-fee-backfill';
/** Stripe builds the fee within minutes; an order still missing it after 30 days will not heal. */
export const LOOKBACK_DAYS = 30;
export const NIGHTLY_LIMIT = 50;

export interface FeeBackfillCandidate {
  order_id: string;
  stripe_payment_intent_id: string | null;
  stripe_checkout_session_id: string | null;
  created_at: string | null;
}

export interface FeeBackfillDeps {
  /** Orders the Payouts line counts as pending, created at or after `since`, newest first. */
  listCandidates: (sinceIso: string, limit: number) => Promise<FeeBackfillCandidate[]>;
  lookup: (ids: {
    paymentIntentId: string | null;
    checkoutSessionId: string | null;
  }) => Promise<ProcessingFeeOutcome>;
  /** Writes the fee only where it is NULL, and resolves the order's alert, in one transaction. */
  recordFee: (
    orderId: string,
    feeCents: number,
    note: string
  ) => Promise<{ feeWritten: boolean; alertsResolved: number }>;
  /** Closes open fee alerts whose order already has a fee. Writes no fee. */
  resolveSettledAlerts: (note: string) => Promise<number>;
  logger?: Pick<Console, 'log' | 'warn' | 'error'>;
}

export interface FeeBackfillResults {
  since: string;
  checked: number;
  filled: number;
  alreadyRecorded: number;
  pending: number;
  notFound: number;
  skippedNoIds: number;
  transient: number;
  alertsResolved: number;
  settledAlertsResolved: number;
  /** Set when Stripe rejected the key: the run stopped at that order. */
  configError: string | null;
  /** Database failures. A non-empty list marks the run failed. */
  errors: string[];
}

export function defaultSince(now: Date): string {
  return new Date(now.getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1_000).toISOString();
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function summaryLine(r: FeeBackfillResults): string {
  return (
    `Stripe fee backfill since ${r.since}: checked ${r.checked}, filled ${r.filled}, ` +
    `pending ${r.pending}, not found ${r.notFound}, errors ${r.errors.length + r.transient}` +
    (r.configError ? `, stopped: ${r.configError}` : '')
  );
}

export async function runFeeBackfill(
  deps: FeeBackfillDeps,
  args: { sinceIso: string; now: Date; limit?: number }
): Promise<FeeBackfillResults> {
  const logger = deps.logger ?? console;
  const stamp = args.now.toISOString();
  const results: FeeBackfillResults = {
    since: args.sinceIso,
    checked: 0,
    filled: 0,
    alreadyRecorded: 0,
    pending: 0,
    notFound: 0,
    skippedNoIds: 0,
    transient: 0,
    alertsResolved: 0,
    settledAlertsResolved: 0,
    configError: null,
    errors: [],
  };

  try {
    results.settledAlertsResolved = await deps.resolveSettledAlerts(
      `Fee already recorded on the order; closed by ${MONITOR_SLUG} on ${stamp}.`
    );
  } catch (error) {
    results.errors.push(`Resolve settled alerts: ${message(error)}`);
  }

  let candidates: FeeBackfillCandidate[];
  try {
    candidates = await deps.listCandidates(args.sinceIso, args.limit ?? NIGHTLY_LIMIT);
  } catch (error) {
    results.errors.push(`List orders: ${message(error)}`);
    return results;
  }

  for (const order of candidates) {
    if (!order.stripe_payment_intent_id && !order.stripe_checkout_session_id) {
      results.skippedNoIds++;
      logger.warn(`Order ${order.order_id} has no payment intent or checkout session; skipped`);
      continue;
    }
    results.checked++;
    const outcome = await deps.lookup({
      paymentIntentId: order.stripe_payment_intent_id,
      checkoutSessionId: order.stripe_checkout_session_id,
    });

    if (outcome.kind === 'config_error') {
      results.configError = outcome.message;
      logger.error(`Stripe rejected the key; stopping at order ${order.order_id}`);
      break;
    }
    if (outcome.kind === 'pending') {
      results.pending++;
      continue;
    }
    if (outcome.kind === 'not_found') {
      results.notFound++;
      logger.warn(`Order ${order.order_id}: Stripe has no fee to read (${outcome.message})`);
      continue;
    }
    if (outcome.kind === 'transient') {
      results.transient++;
      logger.warn(`Order ${order.order_id}: Stripe lookup failed, retried next night`);
      continue;
    }

    try {
      const recorded = await deps.recordFee(
        order.order_id,
        outcome.feeCents,
        `Fee of ${outcome.feeCents} cents recorded from Stripe by ${MONITOR_SLUG} on ${stamp}.`
      );
      if (recorded.feeWritten) results.filled++;
      else results.alreadyRecorded++;
      results.alertsResolved += recorded.alertsResolved;
    } catch (error) {
      results.errors.push(`Record fee for ${order.order_id}: ${message(error)}`);
    }
  }

  logger.log(summaryLine(results));
  return results;
}
