// Cart and payment-link receipt wiring, plus the order readers it needs
// (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { throwIfDbError } from './transientDbError.ts';
import {
  sendCartReceiptOnce,
  type CartReceiptDeps,
  cartReceiptAmounts,
  type ReplayedCartOrder,
} from './cartConfirmationReplay.ts';
import {
  linkCustomerRowId,
  paymentLinkReceiptDeps,
  type PaymentLinkOrderRow,
} from './paymentLinkReceipt.ts';
import { stripeLivemode, supabase } from './webhookContext.ts';
import { sendEntryConfirmationEmail } from './sendEntryConfirmation.ts';

/**
 * MYK9-964: on a redelivery of a fulfilled cart session, the receipt through
 * THE per-session sender (cartConfirmationReplay.ts): sent only while
 * cart_fulfillments.receipt_sent_at is NULL. Throws (5xx) when a read fails,
 * so Stripe redelivers.
 */
export async function sendCartConfirmationOnce(session: Stripe.Checkout.Session) {
  await sendCartReceiptOnce(cartReceiptDeps(session), session.id);
}

/** The Supabase reads, the sender and the marker write behind the receipt gate. */
export function cartReceiptDeps(session: Stripe.Checkout.Session): CartReceiptDeps {
  return {
    readReceiptState: async sessionId => {
      const { data, error } = await supabase
        .from('cart_fulfillments')
        .select('completed_at, receipt_sent_at')
        .eq('stripe_checkout_session_id', sessionId)
        .maybeSingle();
      if (error)
        throw new Error(`Could not read the receipt state of ${sessionId}: ${error.message}`);
      if (!data) return null;
      return {
        latched: data.completed_at !== null,
        receiptSentAt: (data.receipt_sent_at as string | null) ?? null,
      };
    },
    markReceiptSent: async sessionId => {
      const { error } = await supabase
        .from('cart_fulfillments')
        .update({ receipt_sent_at: new Date().toISOString() })
        .eq('stripe_checkout_session_id', sessionId)
        .is('receipt_sent_at', null);
      if (error) {
        // The receipt went out; Stripe redelivers, and Resend's per-session
        // idempotency key makes the resend the same message.
        throw new Error(`Could not mark the receipt of ${sessionId} sent: ${error.message}`);
      }
    },
    readOrder: async sessionId => {
      const { data: order, error } = await supabase
        .from('stripe_orders')
        .select('entry_ids, show_id, metadata, amount_cents, enrollment_id')
        .eq('stripe_checkout_session_id', sessionId)
        .eq('order_type', 'entry')
        .maybeSingle();
      if (error) throw new Error(`Could not read the order of ${sessionId}: ${error.message}`);
      if (!order?.show_id) return null;
      const metadata = (order.metadata ?? {}) as Record<string, unknown>;
      const subtotalCents = Number(metadata.paid_entry_subtotal_cents ?? 0);
      const totalCents =
        metadata.paid_amount_cents == null ? null : Number(metadata.paid_amount_cents);
      return {
        entryIds: (order.entry_ids as string[] | null) ?? [],
        showId: order.show_id as string,
        exhibitorPersonId: await readSessionExhibitorPersonId(
          sessionId,
          typeof metadata.cart_id === 'string' ? metadata.cart_id : null
        ),
        subtotalCents,
        totalCents,
        chargedCents:
          order.amount_cents != null ? Number(order.amount_cents) : (totalCents ?? subtotalCents),
        confirmationNumber: await readOrderConfirmationNumber(
          (order.enrollment_id as string | null) ?? null
        ),
      };
    },
    send: order => sendOrderReceipt(session, order),
  };
}

/** The receipt email for a paid order, cart or waitlist claim (MYK9-2681): one email, one sender. */
function sendOrderReceipt(
  session: Stripe.Checkout.Session,
  order: ReplayedCartOrder,
  omitUnverifiedEntryFees = false
) {
  return sendEntryConfirmationEmail(
    { show_id: order.showId, exhibitor: { person_id: order.exhibitorPersonId ?? '' } },
    order.entryIds,
    session,
    {
      subtotalCents: order.subtotalCents,
      ...cartReceiptAmounts(order),
      totalCents: order.chargedCents,
      confirmationNumber: order.confirmationNumber,
      omitUnverifiedEntryFees,
    }
  );
}

/**
 * MYK9-2681: a paid payment link's receipt, through the same gate and email as a cart.
 * Only a waitlist claim's order names a customer, so only a claim gets one.
 */
export function paymentLinkReceiptGate(session: Stripe.Checkout.Session): CartReceiptDeps {
  return paymentLinkReceiptDeps(
    {
      readLinkStatus: async sessionId => {
        const { data, error } = await supabase
          .from('entry_payment_links')
          .select('status')
          .eq('stripe_checkout_session_id', sessionId)
          .maybeSingle();
        throwIfDbError(error, `Could not read the payment link of ${sessionId}`);
        return (data?.status as string | undefined) ?? null;
      },
      readOrder: async sessionId => {
        const { data, error } = await supabase
          .from('stripe_orders')
          .select(
            'entry_ids, show_id, customer_id, enrollment_id, amount_cents, entry_subtotal_cents, platform_fee_cents'
          )
          .eq('stripe_checkout_session_id', sessionId)
          .eq('order_type', 'entry')
          .maybeSingle();
        throwIfDbError(error, `Could not read the order of ${sessionId}`);
        return (data as PaymentLinkOrderRow | null) ?? null;
      },
      readCustomerPersonId: async customerId => {
        const { data, error } = await supabase
          .from('stripe_customers')
          .select('person_id')
          .eq('id', customerId)
          .maybeSingle();
        throwIfDbError(error, `Could not read stripe customer ${customerId}`);
        return (data?.person_id as string | undefined) ?? null;
      },
      readEntryReceiptStamps: async entryIds => {
        const { data, error } = await supabase
          .from('entries')
          .select('receipt_email_sent_at')
          .in('id', entryIds);
        throwIfDbError(error, `Could not read the receipt stamps of ${session.id}`);
        return ((data ?? []) as { receipt_email_sent_at: string | null }[]).map(
          row => row.receipt_email_sent_at
        );
      },
      readConfirmationNumber: readOrderConfirmationNumber,
    },
    order => sendOrderReceipt(session, order, true)
  );
}

/** MYK9-2681: the stripe_customers row a claim link's order is filed under; null when none. */
export function readLinkCustomerRowId(session: Stripe.Checkout.Session): Promise<string | null> {
  const readRow = async (column: 'id' | 'stripe_customer_id', value: string) => {
    const { data, error } = await supabase
      .from('stripe_customers')
      .select('id')
      .eq(column, value)
      .eq('livemode', stripeLivemode)
      .maybeSingle();
    throwIfDbError(error, `Could not read the stripe customer ${value}`);
    return (data?.id as string | undefined) ?? null;
  };
  return linkCustomerRowId(
    { customer: session.customer ?? null, metadata: session.metadata ?? null },
    { byStripeCustomer: id => readRow('stripe_customer_id', id), byRowId: id => readRow('id', id) }
  );
}

/**
 * The order's confirmation number: enrollments.confirmation_number through the
 * order's enrollment, the same value get_my_checkout_order hands the success
 * page. null when the order has no enrollment; never a stand-in (MYK9-631).
 */
async function readOrderConfirmationNumber(enrollmentId: string | null): Promise<string | null> {
  if (!enrollmentId) return null;
  const { data, error } = await supabase
    .from('enrollments')
    .select('confirmation_number')
    .eq('id', enrollmentId)
    .maybeSingle();
  if (error) {
    throw new Error(`Could not read the confirmation number of ${enrollmentId}: ${error.message}`);
  }
  return (data?.confirmation_number as string | null) || null;
}

/** The paying exhibitor's person id: from the run, else the order's cart. Throws when unreadable. */
async function readSessionExhibitorPersonId(
  sessionId: string,
  cartId: string | null
): Promise<string | null> {
  const run = await readCartFulfillmentRun(sessionId);
  let exhibitorId = run?.exhibitor_id ?? null;
  if (!exhibitorId && cartId) {
    const { data: cart, error } = await supabase
      .from('entry_carts')
      .select('exhibitor_id')
      .eq('id', cartId)
      .maybeSingle();
    if (error) throw new Error(`Could not read cart ${cartId}: ${error.message}`);
    exhibitorId = (cart?.exhibitor_id as string | undefined) ?? null;
  }
  if (!exhibitorId) return null;
  const { data: exhibitor, error } = await supabase
    .from('exhibitor_profiles')
    .select('person_id')
    .eq('id', exhibitorId)
    .maybeSingle();
  if (error) throw new Error(`Could not read exhibitor ${exhibitorId}: ${error.message}`);
  return (exhibitor?.person_id as string | undefined) ?? null;
}

/** The session's fulfillment run, or null. Throws (5xx) when it cannot be read. */
export async function readCartFulfillmentRun(sessionId: string) {
  const { data, error } = await supabase
    .from('cart_fulfillments')
    .select('stripe_checkout_session_id, cart_id, show_id, exhibitor_id, completed_at')
    .eq('stripe_checkout_session_id', sessionId)
    .maybeSingle();
  if (error) {
    throw new Error(`Could not read the fulfillment run for ${sessionId}: ${error.message}`);
  }
  return data as {
    cart_id: string | null;
    show_id: string;
    exhibitor_id: string;
    completed_at: string | null;
  } | null;
}
