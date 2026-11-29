// The plain shapes the nightly Stripe reconciliation (MYK9-1957) compares. Deno-free: the
// Stripe reader and the app store map their sources into these, and compare.ts never sees
// a Stripe or Supabase client.

export type ReconcileKind = 'charge' | 'refund' | 'transfer' | 'dispute';

/** Stripe refund states. `requires_action` is still in flight, like `pending`. */
export type RefundState = 'pending' | 'requires_action' | 'succeeded' | 'failed' | 'canceled';

/** A PaymentIntent as Stripe returned it under the current key. */
export interface StripeChargeFact {
  id: string;
  status: string;
  /** amount_received, in cents. */
  amountCents: number;
  /** metadata.type is an entry checkout ('entry') or an entry payment link. */
  entryCharge: boolean;
  createdAt: string;
}

export interface StripeRefundFact {
  id: string;
  paymentIntentId: string | null;
  /** The refund's charge is an entry charge (see StripeChargeFact.entryCharge). */
  entryCharge: boolean;
  status: string;
  amountCents: number;
  createdAt: string;
}

export interface StripeTransferFact {
  id: string;
  transferGroup: string | null;
  amountCents: number;
  amountReversedCents: number;
  destination: string | null;
  createdAt: string;
}

export interface StripeDisputeFact {
  id: string;
  paymentIntentId: string | null;
  amountCents: number;
  createdAt: string;
}

/** stripe_orders, entry orders only. */
export interface OrderRow {
  id: string;
  paymentIntentId: string | null;
  amountCents: number;
  status: string | null;
  createdAt: string | null;
}

/** refund_requests: the queue rows a charge with no order may stand behind. */
export interface RefundRequestRow {
  id: string;
  kind: string;
  reason: string;
  paymentIntentId: string;
  amountCents: number;
}

/** stripe_order_refunds: always a terminal state (succeeded, failed, canceled). */
export interface OrderRefundRow {
  stripeRefundId: string;
  paymentIntentId: string;
  amountCents: number;
  state: string;
  createdAt: string;
}

/** refund_request_attempts with the request it belongs to. */
export interface RefundAttemptRow {
  id: string;
  stripeRefundId: string | null;
  status: string;
  createdAt: string;
  request: RefundRequestRow;
}

export interface PayoutRow {
  id: string;
  showId: string;
  status: string;
  amountCents: number;
  stripeTransferId: string | null;
  paidStripeAccountId: string | null;
  createdAt: string;
}

/** Everything one night compares, after the candidates and their counterparts are read. */
export interface ReconcileInput {
  /** platform_settings.stripe_livemode_since; null while in test mode. */
  cutoverAt: string | null;
  charges: StripeChargeFact[];
  /** PaymentIntent ids looked up by id that Stripe does not have under this key. */
  missingChargeIds: string[];
  orders: OrderRow[];
  refundRequests: RefundRequestRow[];
  refunds: StripeRefundFact[];
  missingRefundIds: string[];
  orderRefunds: OrderRefundRow[];
  attempts: RefundAttemptRow[];
  transfers: StripeTransferFact[];
  missingTransferIds: string[];
  payouts: PayoutRow[];
  disputes: StripeDisputeFact[];
  /** Dispute ids with a `dispute-created-<id>` alert row (open or resolved). */
  alertedDisputeIds: string[];
}

export interface DifferenceSide {
  /** The Stripe object id, or the app row's table and id. */
  ref: string;
  amountCents: number | null;
  state: string | null;
}

export interface Difference {
  kind: ReconcileKind;
  /** The id in the dedupe key `stripe-reconcile-<kind>-<id>`. */
  id: string;
  /** A short code, e.g. 'one_side_only', 'amount_differs'. */
  problem: string;
  /** One sentence for the alert, naming both figures. */
  summary: string;
  stripe: DifferenceSide | null;
  app: DifferenceSide | null;
}

export interface ReconcileCounts {
  charges: number;
  refunds: number;
  transfers: number;
  disputes: number;
}

export interface ReconcileOutcome {
  counts: ReconcileCounts;
  differences: Difference[];
  /** Refund ids still pending on both sides: re-read next night, whatever their age. */
  unresolvedRefundIds: string[];
}
