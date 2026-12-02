// MYK9-2681: the receipt for a paid waitlist claim, through THE paid receipt
// sender (sendCartReceiptOnce) and the same email as a cart checkout.
//
// A claim is paid through a payment link, not the cart, so its gate cannot be
// cart_fulfillments. Here:
//   * the latch is the link itself: entry_payment_links.status 'paid', closed in
//     the same transaction that records the order;
//   * the recipient is the order's customer (stripe_orders.customer_id ->
//     stripe_customers.person_id). Only a waitlist claim's link names one
//     (stripe-payment-link/claimCustomer.ts), so a mail-in payment request,
//     whose payer is not known, gets no receipt, as before;
//   * the marker is the entries' own receipt stamp (entries.receipt_email_sent_at),
//     which sendEntryConfirmationEmail writes after the provider accepts the email.
//     A failed send stamps nothing, so a redelivery tries again, and Resend's
//     per-session idempotency key makes a repeat the same message.
//
// Deno-free; index.ts injects the reads and the sender.

import {
  sendCartReceiptOnce,
  type CartReceiptDeps,
  type CartReceiptOutcome,
  type ReplayedCartOrder,
} from './cartConfirmationReplay.ts';

export interface PaymentLinkOrderRow {
  entry_ids: string[] | null;
  show_id: string | null;
  customer_id: string | null;
  enrollment_id: string | null;
  amount_cents: number | null;
  entry_subtotal_cents: number | null;
  platform_fee_cents: number | null;
}

export interface PaymentLinkReceiptReads {
  /** entry_payment_links.status for the session, or null when there is no link row. Throws when unreadable. */
  readLinkStatus: (sessionId: string) => Promise<string | null>;
  /** The session's entry order, or null. Throws when unreadable. */
  readOrder: (sessionId: string) => Promise<PaymentLinkOrderRow | null>;
  /** stripe_customers.person_id of that row, or null. Throws when unreadable. */
  readCustomerPersonId: (customerId: string) => Promise<string | null>;
  /** receipt_email_sent_at of each of these entries. Throws when unreadable. */
  readEntryReceiptStamps: (entryIds: string[]) => Promise<(string | null)[]>;
  /** enrollments.confirmation_number of the form, or null. Throws when unreadable. */
  readConfirmationNumber: (enrollmentId: string | null) => Promise<string | null>;
}

/** The receipt state, from the link latch and the entries' own receipt stamps. */
async function readState(reads: PaymentLinkReceiptReads, sessionId: string) {
  const status = await reads.readLinkStatus(sessionId);
  if (status === null) return null;
  const order = await reads.readOrder(sessionId);
  const entryIds = order?.entry_ids ?? [];
  const stamps = entryIds.length > 0 ? await reads.readEntryReceiptStamps(entryIds) : [];
  const allStamped = stamps.length > 0 && stamps.every(stamp => stamp !== null);
  return {
    latched: status === 'paid',
    receiptSentAt: allStamped ? ([...stamps].sort().at(-1) as string) : null,
  };
}

async function readReceiptOrder(
  reads: PaymentLinkReceiptReads,
  sessionId: string
): Promise<ReplayedCartOrder | null> {
  const order = await reads.readOrder(sessionId);
  if (!order?.show_id) return null;
  // A subtotal the reconciliation could not verify stays unknown (null): the receipt then
  // shows only the amount charged, never "Subtotal $0.00" beside a real charge.
  const subtotalCents =
    order.entry_subtotal_cents == null ? null : Number(order.entry_subtotal_cents);
  const totalCents =
    subtotalCents == null || order.platform_fee_cents == null
      ? null
      : subtotalCents + Number(order.platform_fee_cents);
  return {
    entryIds: order.entry_ids ?? [],
    showId: order.show_id,
    exhibitorPersonId: order.customer_id
      ? await reads.readCustomerPersonId(order.customer_id)
      : null,
    subtotalCents,
    totalCents,
    chargedCents:
      order.amount_cents != null ? Number(order.amount_cents) : (totalCents ?? subtotalCents ?? 0),
    confirmationNumber: await reads.readConfirmationNumber(order.enrollment_id),
  };
}

/** The receipt-gate deps for a payment-link session, for sendCartReceiptOnce. */
export function paymentLinkReceiptDeps(
  reads: PaymentLinkReceiptReads,
  send: (order: ReplayedCartOrder) => Promise<boolean>
): CartReceiptDeps {
  return {
    readReceiptState: sessionId => readState(reads, sessionId),
    readOrder: sessionId => readReceiptOrder(reads, sessionId),
    send,
    // sendEntryConfirmationEmail stamps the entries itself once the email is accepted.
    markReceiptSent: async () => {},
  };
}

/** The session fields that name a claim link's claimant. */
export interface ClaimantSessionFields {
  customer: string | { id: string } | null;
  metadata: Record<string, string> | null;
}

export interface ClaimantRowReads {
  /** stripe_customers.id by Stripe's cus_... id in this mode, or null. Throws when unreadable. */
  byStripeCustomer: (stripeCustomerId: string) => Promise<string | null>;
  /** stripe_customers.id when that row still exists in this mode, else null. Throws when unreadable. */
  byRowId: (rowId: string) => Promise<string | null>;
}

/**
 * The stripe_customers row a payment-link order is filed under (MYK9-2681). The claimant's
 * own link names their customer on the session; a link the secretary made is a guest Checkout
 * carrying the claimant's row in server-only metadata (claimant_customer_row_id). Null when
 * neither names a row (a mail-in payment request), so the order keeps customer_id NULL. A
 * metadata row that no longer exists is null too, never a foreign key the order write rejects.
 */
export async function linkCustomerRowId(
  session: ClaimantSessionFields,
  reads: ClaimantRowReads
): Promise<string | null> {
  const customer = session.customer;
  const stripeCustomerId = typeof customer === 'string' ? customer : (customer?.id ?? null);
  if (stripeCustomerId) {
    const row = await reads.byStripeCustomer(stripeCustomerId);
    if (row) return row;
  }
  const claimantRowId = session.metadata?.claimant_customer_row_id?.trim();
  if (!claimantRowId) return null;
  const row = await reads.byRowId(claimantRowId);
  if (!row) console.error(`The claimant's stripe_customers row ${claimantRowId} no longer exists`);
  return row;
}

/**
 * A paid payment link's receipt, through THE sender. A send the provider did not accept
 * throws AFTER the order is recorded, so the webhook answers 5xx and Stripe redelivers. A
 * redelivery finds the order (no second write), sends only while the entries carry no
 * receipt stamp, and Resend's per-session idempotency key makes a repeat the same message.
 */
export async function sendPaymentLinkReceipt(
  deps: CartReceiptDeps,
  sessionId: string
): Promise<CartReceiptOutcome> {
  const outcome = await sendCartReceiptOnce(deps, sessionId);
  if (outcome === 'send_failed') {
    throw new Error(
      `The receipt for payment link ${sessionId} could not be sent; Stripe will retry`
    );
  }
  return outcome;
}
