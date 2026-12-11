// The comparison core of the nightly Stripe reconciliation (MYK9-1957). Pure and Deno-free:
// plain arrays in, differences out. The eligibility table, the counterpart rules and the
// mode boundary are docs/plan-stripe-nightly-reconciliation.md, "The shape".
//
// Every candidate's counterpart was looked up by id before this runs, whatever its date,
// so a transfer made tonight for a payout row created weeks ago matches that row.
import { approvedRefundHasNoOrder } from '../_shared/refundSettlement.ts';
import type {
  Difference,
  OrderRefundRow,
  PayoutRow,
  ReconcileInput,
  ReconcileOutcome,
  RefundAttemptRow,
  RefundRequestRow,
  StripeTransferFact,
} from './reconcileTypes.ts';

// Test data that can never match, listed so the nightly check stops re-raising it (MYK9-2771).
// Seeded demo orders carry made-up `pi_seeddemo_` intents that Stripe never had.
const SEEDED_DEMO_INTENT_PREFIX = 'pi_seeddemo_';
// Test-mode charges whose order row was removed afterwards; the money is test money.
// Add an id here only after the owner has confirmed it is test data.
const ACKNOWLEDGED_TEST_CHARGES = new Set(['pi_3UinhjAIej2Q9UtX0lDsx6Wg']);

const TERMINAL_REFUND_STATES = new Set(['succeeded', 'failed', 'canceled']);

export function usd(cents: number | null): string {
  return cents === null ? 'no amount' : `$${(cents / 100).toFixed(2)}`;
}

function atOrAfter(at: string | null, cutoverAt: string): boolean {
  if (!at) return false;
  const a = Date.parse(at);
  const c = Date.parse(cutoverAt);
  return Number.isFinite(a) && Number.isFinite(c) && a >= c;
}

/**
 * The mode boundary. A Stripe object is a candidate only if it was created after the
 * cutover. An app row is compared when the Stripe id it carries was returned by the
 * current key; a row whose id Stripe does not have, or with no Stripe id yet, is compared
 * only when it was created after the cutover. Before any cutover, everything is compared.
 */
export function makeModeRules(cutoverAt: string | null) {
  return {
    stripeCandidate: (createdAt: string) => cutoverAt === null || atOrAfter(createdAt, cutoverAt),
    appRowWithoutStripe: (createdAt: string | null) =>
      cutoverAt === null || atOrAfter(createdAt, cutoverAt),
  };
}

type Mode = ReturnType<typeof makeModeRules>;

function compareCharges(input: ReconcileInput, mode: Mode, out: Difference[]): number {
  const charges = new Map(input.charges.map(c => [c.id, c]));
  const missing = new Set(input.missingChargeIds);
  const orders = new Map(
    input.orders.filter(o => o.paymentIntentId).map(o => [o.paymentIntentId as string, o])
  );
  // The no-order requests standing in for each charge's order, with what they hold.
  const standIns = new Map<string, RefundRequestRow[]>();
  for (const r of input.refundRequests.filter(approvedRefundHasNoOrder)) {
    standIns.set(r.paymentIntentId, [...(standIns.get(r.paymentIntentId) ?? []), r]);
  }
  const ids = [...new Set([...charges.keys(), ...orders.keys()])].sort();
  let compared = 0;

  for (const id of ids) {
    const charge = charges.get(id);
    const order = orders.get(id);
    if (!order) {
      if (!charge || !charge.entryCharge || charge.status !== 'succeeded') continue;
      if (ACKNOWLEDGED_TEST_CHARGES.has(id)) continue;
      if (!mode.stripeCandidate(charge.createdAt)) continue;
      compared++;
      // A no-order refund request stands in for the order ONLY when the queue says the
      // charge has no order by design. A partly fulfilled cart's request does not.
      const standIn = standIns.get(id);
      if (standIn) {
        // The stand-in holds the whole charge for a person to refund: its amount must be
        // what Stripe took.
        const held = standIn.reduce((sum, r) => sum + r.amountCents, 0);
        if (held !== charge.amountCents) {
          const refs = standIn.map(r => r.id).join(', ');
          out.push({
            kind: 'charge',
            id,
            problem: 'amount_differs',
            summary: `Stripe charge ${id} took ${usd(charge.amountCents)}; refund request ${refs} holds ${usd(held)}.`,
            stripe: { ref: id, amountCents: charge.amountCents, state: charge.status },
            app: { ref: `refund_requests ${refs}`, amountCents: held, state: null },
          });
        }
        continue;
      }
      out.push({
        kind: 'charge',
        id,
        problem: 'one_side_only',
        summary: `Stripe charge ${id} took ${usd(charge.amountCents)}, and the app has no order for it.`,
        stripe: { ref: id, amountCents: charge.amountCents, state: charge.status },
        app: null,
      });
      continue;
    }
    const appSide = {
      ref: `stripe_orders ${order.id}`,
      amountCents: order.amountCents,
      state: order.status,
    };
    if (missing.has(id)) {
      if (id.startsWith(SEEDED_DEMO_INTENT_PREFIX)) continue;
      if (!mode.appRowWithoutStripe(order.createdAt)) continue;
      compared++;
      out.push({
        kind: 'charge',
        id,
        problem: 'one_side_only',
        summary: `Order ${order.id} records ${usd(order.amountCents)} for payment ${id}, which Stripe does not have.`,
        stripe: null,
        app: appSide,
      });
      continue;
    }
    if (!charge) continue;
    compared++;
    const stripeSide = { ref: id, amountCents: charge.amountCents, state: charge.status };
    if (charge.status !== 'succeeded') {
      out.push({
        kind: 'charge',
        id,
        problem: 'intent_not_succeeded',
        summary: `Order ${order.id} records ${usd(order.amountCents)}, but Stripe payment ${id} is ${charge.status}.`,
        stripe: stripeSide,
        app: appSide,
      });
    } else if (charge.amountCents !== order.amountCents) {
      out.push({
        kind: 'charge',
        id,
        problem: 'amount_differs',
        summary: `Stripe charge ${id} took ${usd(charge.amountCents)}; order ${order.id} records ${usd(order.amountCents)}.`,
        stripe: stripeSide,
        app: appSide,
      });
    }
  }
  return compared;
}

interface AppRefund {
  ref: string;
  state: string;
  amountCents: number;
  createdAt: string;
}

/** The app's record of a refund: its ledger row, or for a no-order request its attempt. */
function appRefundFor(
  id: string,
  ledger: Map<string, OrderRefundRow>,
  attempts: Map<string, RefundAttemptRow>
): AppRefund | null {
  const row = ledger.get(id);
  if (row) {
    return {
      ref: `stripe_order_refunds ${id}`,
      state: row.state,
      amountCents: row.amountCents,
      createdAt: row.createdAt,
    };
  }
  const attempt = attempts.get(id);
  // An approved refund on a request with an order books a ledger row when it settles; its
  // attempt alone is not the app's record of the money.
  if (!attempt || !approvedRefundHasNoOrder(attempt.request)) return null;
  return {
    ref: `refund_request_attempts ${attempt.id}`,
    state: attempt.status,
    amountCents: attempt.request.amountCents,
    createdAt: attempt.createdAt,
  };
}

function compareRefunds(
  input: ReconcileInput,
  mode: Mode,
  out: Difference[],
  unresolved: string[]
): number {
  const stripe = new Map(input.refunds.map(r => [r.id, r]));
  const missing = new Set(input.missingRefundIds);
  const ledger = new Map(input.orderRefunds.map(r => [r.stripeRefundId, r]));
  const attempts = new Map(
    input.attempts.filter(a => a.stripeRefundId).map(a => [a.stripeRefundId as string, a])
  );
  const ids = [...new Set([...stripe.keys(), ...ledger.keys(), ...attempts.keys()])].sort();
  let compared = 0;

  for (const id of ids) {
    const refund = stripe.get(id);
    const app = appRefundFor(id, ledger, attempts);
    const appSide = app ? { ref: app.ref, amountCents: app.amountCents, state: app.state } : null;
    if (missing.has(id)) {
      if (!app || !mode.appRowWithoutStripe(app.createdAt)) continue;
      compared++;
      out.push({
        kind: 'refund',
        id,
        problem: 'one_side_only',
        summary: `${app.ref} records a ${app.state} refund of ${usd(app.amountCents)}, which Stripe does not have.`,
        stripe: null,
        app: appSide,
      });
      continue;
    }
    if (!refund) continue;
    // Subscription refunds are excluded; so is a refund from before the cutover that the
    // app holds no row for.
    if (!app && (!refund.entryCharge || !mode.stripeCandidate(refund.createdAt))) continue;
    const stripeTerminal = TERMINAL_REFUND_STATES.has(refund.status);
    const appTerminal = app !== null && TERMINAL_REFUND_STATES.has(app.state);
    if (!stripeTerminal && !appTerminal) {
      unresolved.push(id); // pending on both sides: deferred, re-read next night
      continue;
    }
    compared++;
    const stripeSide = { ref: id, amountCents: refund.amountCents, state: refund.status };
    if (!app) {
      out.push({
        kind: 'refund',
        id,
        problem: 'one_side_only',
        summary: `Stripe refund ${id} (${refund.status}, ${usd(refund.amountCents)}) has no record in the app.`,
        stripe: stripeSide,
        app: null,
      });
    } else if (refund.status !== app.state) {
      out.push({
        kind: 'refund',
        id,
        problem: 'state_differs',
        summary: `Stripe refund ${id} is ${refund.status}; ${app.ref} records it as ${app.state}.`,
        stripe: stripeSide,
        app: appSide,
      });
    } else if (refund.amountCents !== app.amountCents) {
      out.push({
        kind: 'refund',
        id,
        problem: 'amount_differs',
        summary: `Stripe refund ${id} is ${usd(refund.amountCents)}; ${app.ref} records ${usd(app.amountCents)}.`,
        stripe: stripeSide,
        app: appSide,
      });
    }
  }
  return compared;
}

/**
 * Payouts that have, or should have, a transfer. A completed $0 payout (processShow
 * completes a fully refunded show at zero without sending) needs none; any row that
 * carries a transfer id is still checked.
 */
export function payoutIsEligible(p: PayoutRow): boolean {
  return p.stripeTransferId !== null || (p.status === 'completed' && p.amountCents > 0);
}

function comparePayout(t: StripeTransferFact, p: PayoutRow, out: Difference[]) {
  const net = t.amountCents - t.amountReversedCents;
  // A failed row that carries a transfer id says no money stayed with the club.
  const expected = p.status === 'failed' ? 0 : p.amountCents;
  const stripeSide = { ref: t.id, amountCents: net, state: t.destination };
  const appSide = { ref: `show_payouts ${p.id}`, amountCents: expected, state: p.status };
  if (net !== expected) {
    const reversed = t.amountReversedCents > 0 ? `, ${usd(t.amountReversedCents)} reversed` : '';
    out.push({
      kind: 'transfer',
      id: t.id,
      problem: 'amount_differs',
      summary: `Stripe transfer ${t.id} nets ${usd(net)} (${usd(t.amountCents)} sent${reversed}); payout ${p.id} (${p.status}) records ${usd(expected)}.`,
      stripe: stripeSide,
      app: appSide,
    });
  } else if (p.paidStripeAccountId !== null && t.destination !== p.paidStripeAccountId) {
    out.push({
      kind: 'transfer',
      id: t.id,
      problem: 'destination_differs',
      summary: `Stripe transfer ${t.id} went to ${t.destination ?? 'no account'}; payout ${p.id} records ${p.paidStripeAccountId}.`,
      stripe: stripeSide,
      app: { ...appSide, state: p.paidStripeAccountId },
    });
  } else if (p.paidStripeAccountId === null && p.status !== 'failed') {
    // The row never recorded where the money went (paid_destination_checked false), so
    // the destination cannot be called a match.
    out.push({
      kind: 'transfer',
      id: t.id,
      problem: 'destination_unchecked',
      summary: `Stripe transfer ${t.id} went to ${t.destination ?? 'no account'}; payout ${p.id} records no destination, so it was never checked.`,
      stripe: stripeSide,
      app: { ...appSide, state: null },
    });
  }
}

function compareTransfers(input: ReconcileInput, mode: Mode, out: Difference[]): number {
  const eligible = input.payouts.filter(payoutIsEligible);
  const byTransfer = new Map(
    eligible.filter(p => p.stripeTransferId).map(p => [p.stripeTransferId as string, p])
  );
  const missing = new Set(input.missingTransferIds);
  const seen = new Set<string>();
  let compared = 0;

  for (const t of [...input.transfers].sort((a, b) => a.id.localeCompare(b.id))) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    const payout = byTransfer.get(t.id);
    if (payout) {
      compared++;
      comparePayout(t, payout, out);
      continue;
    }
    if (!t.transferGroup || !mode.stripeCandidate(t.createdAt)) continue;
    compared++;
    out.push({
      kind: 'transfer',
      id: t.id,
      problem: 'one_side_only',
      summary: `Stripe transfer ${t.id} sent ${usd(t.amountCents)} for show ${t.transferGroup}, and no payout row carries it.`,
      stripe: {
        ref: t.id,
        amountCents: t.amountCents - t.amountReversedCents,
        state: t.destination,
      },
      app: null,
    });
  }

  const done = new Set<string>();
  for (const p of [...eligible].sort((a, b) => a.id.localeCompare(b.id))) {
    if (done.has(p.id)) continue;
    done.add(p.id);
    const appSide = { ref: `show_payouts ${p.id}`, amountCents: p.amountCents, state: p.status };
    if (p.stripeTransferId === null) {
      if (!mode.appRowWithoutStripe(p.createdAt)) continue;
      compared++;
      out.push({
        kind: 'transfer',
        id: p.id,
        problem: 'one_side_only',
        summary: `Payout ${p.id} is ${p.status} for ${usd(p.amountCents)} but carries no Stripe transfer.`,
        stripe: null,
        app: appSide,
      });
    } else if (missing.has(p.stripeTransferId) && !seen.has(p.stripeTransferId)) {
      if (!mode.appRowWithoutStripe(p.createdAt)) continue;
      compared++;
      out.push({
        kind: 'transfer',
        id: p.stripeTransferId,
        problem: 'one_side_only',
        summary: `Payout ${p.id} records transfer ${p.stripeTransferId} for ${usd(p.amountCents)}, which Stripe does not have.`,
        stripe: null,
        app: appSide,
      });
    }
  }
  return compared;
}

function compareDisputes(input: ReconcileInput, mode: Mode, out: Difference[]): number {
  const alerted = new Set(input.alertedDisputeIds);
  let compared = 0;
  for (const d of [...input.disputes].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!mode.stripeCandidate(d.createdAt)) continue;
    compared++;
    if (alerted.has(d.id)) continue;
    out.push({
      kind: 'dispute',
      id: d.id,
      problem: 'one_side_only',
      summary: `Stripe dispute ${d.id} (${usd(d.amountCents)} on payment ${d.paymentIntentId ?? 'unknown'}) never raised a dispute alert: the webhook missed it.`,
      stripe: { ref: d.id, amountCents: d.amountCents, state: null },
      app: null,
    });
  }
  return compared;
}

export function compareLedgers(input: ReconcileInput): ReconcileOutcome {
  const mode = makeModeRules(input.cutoverAt);
  const differences: Difference[] = [];
  const unresolvedRefundIds: string[] = [];
  const counts = {
    charges: compareCharges(input, mode, differences),
    refunds: compareRefunds(input, mode, differences, unresolvedRefundIds),
    transfers: compareTransfers(input, mode, differences),
    disputes: compareDisputes(input, mode, differences),
  };
  return { counts, differences, unresolvedRefundIds };
}
