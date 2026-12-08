// Resumable cart fulfillment run and the refund queueing for carts it cannot
// honor (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { extractPaymentIntentId } from '../_shared/entryFromCartItem.ts';
import { decodeStampedPlatformFeeRates } from '../_shared/platformFee.ts';
import { buildOrderSnapshotFields } from '../_shared/orderSnapshot.ts';
import {
  cartOverflowKeptFeeCents,
  decideCartOverflowRefund,
} from '../_shared/cartOverflowRefund.ts';
import { decideFreshSessionGate } from '../_shared/freshSessionGate.ts';
import { claimAbandonedCartRefund } from '../_shared/refundRequests.ts';
import { unclaimableCartChargeAlert } from '../_shared/refundAlertCopy.ts';
import {
  queueUnfulfilledChargeRefund,
  type UnfulfilledChargeInput,
} from '../_shared/unfulfilledChargeRefund.ts';
import {
  CART_FULFILLMENT_LINE_COLUMNS,
  workCartLines,
  type CartFulfillmentLine,
} from './cartFulfillment.ts';
import { closeCartThenSendReceipt } from './cartConfirmationReplay.ts';
import {
  stripe,
  stripeLivemode,
  supabase,
  refundQueueDeps,
  orderExistsForSession,
  fetchProcessingFeeCents,
  warnMissingProcessingFee,
} from './webhookContext.ts';
import { cartReceiptDeps, readCartFulfillmentRun } from './cartReceipts.ts';
import { payFinishPaymentLine } from './payFinishPaymentLine.ts';
import {
  stampWithdrawalSnapshot,
  resolvePaidWaitlistOffers,
  serializeCartOverflowRefundDecision,
} from './paidEntryHelpers.ts';

/**
 * MYK9-964: a redelivery of a session whose run began (and did not latch).
 * Every first-time check passed when the run began, and the snapshot is the
 * truth now: the cart, which its owner may since have edited or deleted, is
 * not read. Stripe's own facts (amount, stamped fee rates) are read again.
 */
export async function resumeCartFulfillment(
  session: Stripe.Checkout.Session,
  run: NonNullable<Awaited<ReturnType<typeof readCartFulfillmentRun>>>
) {
  if (run.completed_at) {
    console.log(`Session ${session.id}: cart fulfillment already latched — nothing to replay`);
    return;
  }
  const paymentIntentId = extractPaymentIntentId(session.payment_intent);
  const freshSession = await stripe.checkout.sessions.retrieve(session.id);
  const gate = decideFreshSessionGate(freshSession);
  if (gate.action === 'skip' || gate.amountTotalCents == null || !paymentIntentId) {
    throw new Error(`Session ${session.id}: cannot resume its cart fulfillment yet`);
  }
  const { data: exhibitor, error } = await supabase
    .from('exhibitor_profiles')
    .select('person_id')
    .eq('id', run.exhibitor_id)
    .maybeSingle();
  if (error) throw new Error(`Could not read the exhibitor of ${session.id}: ${error.message}`);

  console.log(`Session ${session.id}: replaying its cart fulfillment run`);
  await fulfillCartRun({
    session,
    cartId: run.cart_id,
    showId: run.show_id,
    exhibitorPersonId: (exhibitor?.person_id as string | undefined) ?? null,
    paymentIntentId,
    freshTotalCents: gate.amountTotalCents,
    stampedFeeRates: decodeStampedPlatformFeeRates(
      freshSession.metadata,
      Deno.env.get('PLATFORM_FEE_PERCENT')
    ),
  });
}

/**
 * MYK9-963: a paid cart checkout that created NOTHING. Its FULL charge is
 * queued for a site admin's approval (unfulfilledChargeRefund.ts); nothing is
 * refunded here. `chargedCents` is the fresh amount when the caller already
 * read it; otherwise the session is read again from Stripe.
 */
export async function queueUnfulfilledCharge(
  session: Stripe.Checkout.Session,
  input: Omit<UnfulfilledChargeInput, 'sessionId' | 'paymentIntentId' | 'chargedCents'> & {
    chargedCents?: number | null;
  }
) {
  let chargedCents = input.chargedCents;
  if (chargedCents === undefined) {
    const fresh = await stripe.checkout.sessions.retrieve(session.id);
    const gate = decideFreshSessionGate(fresh);
    if (gate.action === 'skip') {
      console.log(`Checkout session ${session.id}: ${gate.reason} — waiting`);
      return;
    }
    chargedCents = gate.amountTotalCents;
  }
  await queueUnfulfilledChargeRefund(refundQueueDeps, {
    ...input,
    sessionId: session.id,
    paymentIntentId: extractPaymentIntentId(session.payment_intent),
    chargedCents,
  });
}

/**
 * The cart could not be held for this session (begin_cart_fulfillment said
 * not_claimable): a racing abandonment (MYK9-874), a second paid session on a
 * cart already fulfilled (a duplicate charge), or a concurrent first delivery.
 */
export async function handleUnclaimableCart(input: {
  session: Stripe.Checkout.Session;
  cartId: string;
  showId: string | null;
  cartStatus: string | null;
  freshTotalCents: number;
}) {
  const { session, cartId } = input;
  const dupIntentId = extractPaymentIntentId(session.payment_intent);
  if (await orderExistsForSession(session.id)) {
    console.log(`Cart ${cartId} already processed for session ${session.id} — skipping`);
    return;
  }
  // MYK9-874: the cart was abandoned after the read above. The RPC claims it
  // for refund only if it is abandoned/expired and still on this session.
  if (dupIntentId) {
    const abandonedOutcome = await claimAbandonedCartRefund(refundQueueDeps, {
      cartId,
      sessionId: session.id,
      paymentIntentId: dupIntentId,
      // The full charge, service fee included (MYK9-997).
      chargedCents: input.freshTotalCents,
    });
    if (abandonedOutcome !== 'not_refundable') return;

    // MYK9-963: the cart is not open for this session, and begin_cart_fulfillment
    // found no run for it (a concurrent delivery of the SAME session gets
    // 'resumed', never this), so this session can never be fulfilled. Queue
    // its full charge unless its payment intent owns entries. A failed read is
    // a 5xx, never "no entries". The queue RPC re-checks order, run and
    // entries atomically ('delivered').
    const { data: intentEntries, error: intentEntriesError } = await supabase
      .from('entries')
      .select('id')
      .eq('stripe_payment_intent_id', dupIntentId)
      .limit(1);
    if (intentEntriesError) {
      throw new Error(
        `Could not read the entries of ${dupIntentId} for ${session.id}: ${intentEntriesError.message}`
      );
    }
    if (!intentEntries || intentEntries.length === 0) {
      console.error(
        `CRITICAL: paid session ${session.id} (${dupIntentId}) hit unclaimable cart ${cartId} (${input.cartStatus ?? 'gone'}) — no entries`
      );
      await queueUnfulfilledCharge(session, {
        reason: 'cart_not_claimable',
        cartId,
        showId: input.showId,
        detail: { cart_status: input.cartStatus },
        chargedCents: input.freshTotalCents,
        copy: unclaimableCartChargeAlert({
          sessionId: session.id,
          cartId,
          cartStatus: input.cartStatus,
        }),
      });
      return;
    }
  }
  console.log(`Cart ${cartId} already processed (duplicate event delivery) — skipping`);
}

/**
 * Work the session's snapshotted lines (recording each outcome), then close
 * the latch with the order and any cart-overflow refund request, and send the
 * confirmation from the delivery that closed it. Throws (5xx) on any write it
 * cannot confirm; the redelivery replays the recorded outcomes.
 */
export async function fulfillCartRun(ctx: {
  session: Stripe.Checkout.Session;
  cartId: string | null;
  showId: string;
  exhibitorPersonId: string | null;
  paymentIntentId: string;
  freshTotalCents: number;
  stampedFeeRates: ReturnType<typeof decodeStampedPlatformFeeRates>;
}) {
  const { session, showId, paymentIntentId, freshTotalCents, stampedFeeRates } = ctx;
  const cartLabel = ctx.cartId ?? `(deleted cart of ${session.id})`;
  const lines = await workCartLines(
    {
      ...refundQueueDeps,
      readLines: readCartFulfillmentLines,
      payFinishPaymentLine: line =>
        payFinishPaymentLine(line, { showId, paymentIntentId, sessionId: session.id }),
    },
    session.id
  );
  const { entryIds, paidLineIds, noServiceLineIds, lineAmountsById } = lines;

  await resolvePaidWaitlistOffers(paidLineIds, session.id);

  // Freeze the withdrawal policy these entries were paid under (best-effort).
  await stampWithdrawalSnapshot([...new Set([...entryIds, ...paidLineIds])], showId);

  const overflowRefundDecision = decideCartOverflowRefund({
    paymentIntentId,
    sessionAmountTotalCents: freshTotalCents,
    paidLineIds,
    noServiceLineIds,
    lineAmountsById,
    // The STAMPED rates, so the flat per-checkout component and the floor stay
    // with the served lines instead of being refunded away (MYK9-197 B1).
    platformFeeRates: stampedFeeRates,
  });
  const paidEntrySubtotalCents = paidLineIds.reduce(
    (sum, id) => sum + (lineAmountsById.get(id) ?? 0),
    0
  );
  const paidOrderAmountCents = overflowRefundDecision.paidAmountCents ?? paidEntrySubtotalCents;

  if (noServiceLineIds.length > 0) {
    console.error(
      `Cart ${cartLabel} paid (${paymentIntentId}) with ${entryIds.length} paid entries, ` +
        `${lines.waitlisted.length} waitlisted, ${lines.denied.length} denied, ` +
        `${lines.failed.length} failed`
    );
  }

  const { data: stripeCustomer } = ctx.exhibitorPersonId
    ? await supabase
        .from('stripe_customers')
        .select('id')
        .eq('person_id', ctx.exhibitorPersonId)
        .eq('livemode', stripeLivemode)
        .maybeSingle()
    : { data: null };

  // Immutable financial snapshot (MYK9-54): the service fee the platform
  // KEEPS, on the served lines only, at the stamped rate (the unserved lines'
  // share is refunded with them; owner rule 2026-10-04, cartOverflowRefund.ts),
  // plus Stripe's actual processing fee. A missing processing fee stays NULL
  // (pending), never an estimated zero.
  const snapshotProcessingFeeCents = await fetchProcessingFeeCents(paymentIntentId);
  const snapshotPlatformFeeCents = cartOverflowKeptFeeCents({
    paidSubtotalCents: paidEntrySubtotalCents,
    rates: stampedFeeRates,
  });

  // The stripe_orders row, inserted by complete_cart_fulfillment in the SAME
  // transaction as the latch and the refund request.
  const order = {
    customer_id: stripeCustomer?.id ?? null,
    stripe_payment_intent_id: paymentIntentId,
    stripe_checkout_session_id: session.id,
    // COLLECTION INVARIANT (see _shared/orderSnapshot.ts): amount_cents is the
    // GROSS amount the customer was actually charged — the full session total,
    // NOT pre-netted by the cart-overflow refund. The overflow share is queued
    // for approval (MYK9-964) and, once refunded, booked make_whole on this
    // order, so collected = amount_cents − refunds subtracts it EXACTLY ONCE.
    // Denied/waitlisted/no-service cart lines remain explicit metadata and never
    // masquerade as paid entry_ids; the paid-only service amount lives in
    // metadata.paid_amount_cents and in entry_subtotal_cents below.
    amount_cents: freshTotalCents,
    ...buildOrderSnapshotFields({
      entrySubtotalCents: paidEntrySubtotalCents,
      platformFeeCents: snapshotPlatformFeeCents,
      platformFeeRate: stampedFeeRates.percent,
      stripeProcessingFeeCents: snapshotProcessingFeeCents,
    }),
    currency: session.currency || 'usd',
    status: 'succeeded',
    order_type: 'entry',
    metadata: {
      cart_id: ctx.cartId,
      entry_count: entryIds.length,
      paid_entry_count: entryIds.length,
      collected_amount_cents: freshTotalCents,
      paid_amount_cents: paidOrderAmountCents,
      paid_entry_subtotal_cents: paidEntrySubtotalCents,
      overflow_refund: serializeCartOverflowRefundDecision(overflowRefundDecision),
      waitlisted_cart_item_ids: lines.waitlisted.map(line => line.cartItemId),
      waitlist_entry_ids: lines.waitlisted
        .map(line => line.waitlistEntryId)
        .filter((id): id is string => Boolean(id)),
      denied_cart_item_ids: lines.denied.map(line => line.cartItemId),
      failed_cart_item_ids: lines.failed.map(line => line.cartItemId),
    },
    show_id: showId,
    entry_ids: entryIds,
    paid_at: new Date().toISOString(),
  };

  // Close the latch, then confirm. The order exists afterwards whichever call
  // closed the latch (this one, its own retry after a lost response, or a
  // concurrent delivery), so the confirmation goes through the ONE
  // stamp-aware sender, as on both replay-first branches; the stamp alone
  // decides whether an email is sent (MYK9-964). Its totals come from the
  // order row, never the owner-writable cart.
  await closeCartThenSendReceipt(
    refundQueueDeps,
    {
      sessionId: session.id,
      cartId: cartLabel,
      paymentIntentId,
      order,
      decision: overflowRefundDecision,
      lines,
    },
    cartReceiptDeps(session)
  );

  if (snapshotProcessingFeeCents === null) {
    await warnMissingProcessingFee(paymentIntentId, `cart ${cartLabel}`);
  }

  console.log(`Entry payment completed for cart ${cartLabel}: ${entryIds.length} entries`);
}

/** The session's snapshotted cart lines, in line order. Throws (5xx) when unreadable. */
async function readCartFulfillmentLines(sessionId: string): Promise<CartFulfillmentLine[]> {
  const { data, error } = await supabase
    .from('cart_fulfillment_lines')
    .select(CART_FULFILLMENT_LINE_COLUMNS)
    .eq('stripe_checkout_session_id', sessionId)
    .order('line_no');
  if (error) throw new Error(`Could not read the cart lines of ${sessionId}: ${error.message}`);
  return (data ?? []) as CartFulfillmentLine[];
}
