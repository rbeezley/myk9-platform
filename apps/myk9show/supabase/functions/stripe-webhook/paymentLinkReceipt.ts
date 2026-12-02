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

import type { CartReceiptDeps, ReplayedCartOrder } from './cartConfirmationReplay.ts';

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
  const subtotalCents = Number(order.entry_subtotal_cents ?? 0);
  const totalCents =
    order.entry_subtotal_cents == null || order.platform_fee_cents == null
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
      order.amount_cents != null ? Number(order.amount_cents) : (totalCents ?? subtotalCents),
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

/**
 * The stripe_customers row of a payment-link session's customer (MYK9-2681): null when the
 * session names none (a mail-in payment request), so its order keeps customer_id NULL.
 * `lookup` reads the row by Stripe's cus_... id in this mode; it throws when unreadable.
 */
export async function linkCustomerRowId(
  customer: string | { id: string } | null,
  lookup: (stripeCustomerId: string) => Promise<string | null>
): Promise<string | null> {
  const stripeCustomerId = typeof customer === 'string' ? customer : (customer?.id ?? null);
  if (!stripeCustomerId) return null;
  return lookup(stripeCustomerId);
}
