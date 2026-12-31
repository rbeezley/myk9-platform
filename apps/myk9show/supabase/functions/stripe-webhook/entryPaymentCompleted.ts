// Cart (entry_payment) checkout completion: claim, verify and fulfill the cart
// (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { extractPaymentIntentId } from '../_shared/entryFromCartItem.ts';
import { sessionMatchesCart } from '../_shared/sessionCartGuard.ts';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { loadStoredEntryJunior, priceCartItems } from '../_shared/cartItemPricing.ts';
import { showTimeZoneFromTrials, type ShowTrialZoneRow } from '../_shared/showTimeZone.ts';
import {
  calculatePlatformFeeCents,
  decodeStampedPlatformFeeRates,
} from '../_shared/platformFee.ts';
import { decideFreshSessionGate } from '../_shared/freshSessionGate.ts';
import { throwIfDbError, throwIfSingleReadFailed } from './transientDbError.ts';
import {
  claimAbandonedCartRefund,
  REFUNDABLE_ABANDONED_CART_STATUSES,
} from '../_shared/refundRequests.ts';
import {
  cartClassesNotInShowChargeAlert,
  noCartChargeAlert,
  paidAmountMismatchChargeAlert,
  showDeletedChargeAlert,
  staleCheckoutChargeAlert,
} from '../_shared/refundAlertCopy.ts';
import {
  loadCartPriceSnapshotLineItems,
  verifyPaidCartCharge,
  type CartSnapshotItem,
} from '../_shared/cartPriceSnapshot.ts';
import { beginCartFulfillment } from './cartFulfillment.ts';
import { stripe, supabase, refundQueueDeps } from './webhookContext.ts';
import { readCartFulfillmentRun } from './cartReceipts.ts';
import {
  resumeCartFulfillment,
  queueUnfulfilledCharge,
  handleUnclaimableCart,
  fulfillCartRun,
} from './cartFulfillmentRun.ts';

/**
 * Handle entry payment completion
 * - Updates cart status
 * - Creates actual entries from cart items
 * - Creates stripe_orders record
 */
/**
 * `paidAtIso` is the event's own time (paidAtIsoFromEvent): the cart's expiry
 * and the day-of fee tier are judged at the moment Stripe reported the payment,
 * so a redelivery after a retryable failure (MYK9-2338) is not refused because
 * the cart expired, or the tier changed, while Stripe waited to retry.
 */
export async function handleEntryPaymentCompleted(
  session: Stripe.Checkout.Session,
  paidAtIso: string
) {
  const cartId = session.metadata?.cart_id;
  if (!cartId) {
    console.error('No cart_id in session metadata');
    return;
  }

  console.log(`Processing entry payment for cart: ${cartId}`);

  // MYK9-964: a run this session already began is REPLAYED from its snapshot;
  // none of the first-time validation below runs again.
  const run = await readCartFulfillmentRun(session.id);
  if (run) {
    await resumeCartFulfillment(session, run);
    return;
  }

  // Get cart with items
  const { data: cart, error: cartError } = await supabase
    .from('entry_carts')
    .select(
      `
      *,
      exhibitor:exhibitor_profiles(id, person_id),
      items:entry_cart_items(
        id,
        entry_id,
        dog_id,
        class_id,
        handler_id,
        entry_fee_cents,
        junior_fee_declared,
        jump_height,
        special_requests
      )
    `
    )
    .eq('id', cartId)
    .single();

  // A read ERROR is not a missing cart: 5xx, and Stripe redelivers (MYK9-963).
  // PGRST116 is .single() finding no row.
  if (cartError && cartError.code !== 'PGRST116') {
    throw new Error(`Could not read cart ${cartId} for ${session.id}: ${cartError.message}`);
  }
  if (!cart) {
    // A PAID session whose cart row is gone (owner DELETE is allowed by RLS,
    // and Checkout tabs stay payable until they expire): charge taken, zero
    // entries. MYK9-963: its full charge is queued for approval.
    console.error(`Cart ${cartId} not found for paid session ${session.id}`);
    await queueUnfulfilledCharge(session, {
      reason: 'no_cart',
      cartId,
      showId: null,
      detail: {},
      copy: noCartChargeAlert({ sessionId: session.id, cartId }),
    });
    return;
  }

  // MYK9-874: the exhibitor abandoned the cart while this Checkout page stayed
  // payable, then paid it. The fulfillment claim below needs 'active', so it
  // can never win; hold the cart for an approved refund instead (and return
  // 2xx on every re-delivery rather than failing the claim forever).
  if (
    REFUNDABLE_ABANDONED_CART_STATUSES.has(cart.status) &&
    cart.stripe_checkout_session_id === session.id
  ) {
    const abandonedSession = await stripe.checkout.sessions.retrieve(session.id);
    const abandonedGate = decideFreshSessionGate(abandonedSession);
    if (abandonedGate.action === 'skip') {
      console.log(`Checkout session ${session.id}: ${abandonedGate.reason} — waiting`);
      return;
    }
    const outcome = await claimAbandonedCartRefund(refundQueueDeps, {
      cartId,
      sessionId: session.id,
      paymentIntentId: extractPaymentIntentId(session.payment_intent),
      // The exhibitor got nothing: the request is the FULL charge, service fee
      // included (owner rule 2026-10-04, MYK9-997).
      chargedCents: abandonedGate.amountTotalCents,
    });
    if (outcome !== 'not_refundable') return;
  }

  // Refuse a paid session the cart no longer points at: the exhibitor started
  // checkout, abandoned the Stripe tab, changed the cart, then paid the OLD
  // page — entries from the CURRENT cart would not match the stale charge
  // (Codex round-3 P1). Cart mutations null stripe_checkout_session_id, which
  // is what makes this id equality decisive. The cart stays active so a fresh
  // checkout works; the operator refunds the stale charge.
  const staleGuard = sessionMatchesCart({
    sessionId: session.id,
    sessionAmountTotal: session.amount_total ?? null,
    cartSessionId: cart.stripe_checkout_session_id ?? null,
    cartTotalCents: cart.total_cents ?? null,
    cartItemCount: cart.items?.length ?? 0,
    cartExpiresAt: cart.expires_at ?? null,
    nowIso: paidAtIso,
    cartSubtotalCents: cart.subtotal_cents ?? null,
    itemFeesSumCents: (cart.items ?? []).reduce(
      (sum: number, i: { entry_fee_cents: number }) => sum + (i.entry_fee_cents ?? 0),
      0
    ),
  });
  if (!staleGuard.ok) {
    console.error(`CRITICAL: stale-session payment for cart ${cartId} — ${staleGuard.reason}`);
    await queueUnfulfilledCharge(session, {
      reason: 'stale_checkout',
      cartId,
      showId: cart.show_id ?? null,
      detail: { stale_reason: staleGuard.reason },
      copy: staleCheckoutChargeAlert({
        sessionId: session.id,
        cartId,
        staleReason: staleGuard.reason,
      }),
    });
    return;
  }

  // Round-15 P1: every number the guard above compared is OWNER-WRITABLE
  // (cart totals, item fees — migration 009's update policies have no column
  // restrictions), and the pinned webhook payload omits amount_total. A user
  // could mutate item fees AND the stored subtotal in lockstep after starting
  // checkout, pay the original Stripe amount, and get inflated paid entries
  // (which the payout cron would then pay the club for). Verify against two
  // sources the payer cannot write: a FRESH session retrieve from Stripe's
  // API (modern SDK version — amount_total always present) and authoritative
  // per-item fees recomputed from show/class pricing. Runs BEFORE the claim
  // so a rejected cart stays active. MYK9-2036: for a session stamped with a
  // price snapshot, the second source is Stripe's own line items (the prices
  // sold at checkout) instead of a recomputation; see verifyPaidCartCharge.
  const freshSession = await stripe.checkout.sessions.retrieve(session.id);
  const freshGate = decideFreshSessionGate(freshSession);
  if (freshGate.action === 'skip') {
    // Delayed-notification methods (e.g. some bank debits) fire
    // checkout.session.completed before money actually lands; Stripe redrives
    // this exact handler via checkout.session.async_payment_succeeded once it
    // does (both events route to handleCheckoutCompleted — see the event
    // switch above). ACK the webhook without processing.
    console.log(`Checkout session ${session.id}: ${freshGate.reason} — waiting for a paid event`);
    return;
  }
  const freshTotalCents = freshGate.amountTotalCents;

  const { data: showFees, error: showFeesError } = await supabase
    .from('shows')
    // MYK9-1198: the trials carry the show's zone, which decides the day-of tier.
    .select(
      'pre_entry_fee, day_of_show_fee, junior_handler_fee, organization, start_date, early_discount_ends_on, deleted_at, trials(id, date, timezone)'
    )
    .eq('id', cart.show_id)
    .single();

  const classIds = [...new Set(cart.items.map((i: { class_id: string }) => i.class_id))];
  // Filter to only classes whose trial belongs to this show (P1b class-show
  // membership check). A class from a different show would pass the fee
  // verification only by coincidence of equal fees, but would produce an entry
  // with a trial_id from the wrong show.
  const { data: classRows, error: classesError } = await supabase
    .from('classes')
    .select('id, trial_id, entry_fee, trial:trials!inner(show_id)')
    .in('id', classIds)
    .eq('trial.show_id', cart.show_id);

  // MYK9-2338: a failed read is not missing data. Nothing is written yet, so
  // throw and let Stripe retry; only absent rows reach the alert below.
  throwIfSingleReadFailed(showFeesError, `Could not read show fees for cart ${cartId}`);
  throwIfDbError(classesError, `Could not read classes for cart ${cartId}`);
  if (freshTotalCents == null || showFeesError || !showFees || classesError || !classRows) {
    console.error(
      `CRITICAL: cannot verify paid amount for cart ${cartId} — ` +
        `freshTotal=${freshTotalCents}, showFeesError=${showFeesError?.message}, classesError=${classesError?.message}`
    );
    await alertAdmin(
      'Paid checkout could not be verified — entries NOT created',
      `<p>Checkout session <code>${session.id}</code> was PAID, but the authoritative
       fee data needed to verify the amount could not be loaded, so no entries were
       created and Stripe will not retry. The cart is untouched.</p>
       <p>The money was taken. Send the payment notice again from the Stripe dashboard
       (Developers → Events → Resend). If this alert comes back, ask a developer to check the
       payment webhook's logs.</p>`,
      { source: 'stripe-webhook', dedupeKey: `checkout-verify-failed-${session.id}` }
    );
    return;
  }

  // MYK9-3114: the show was deleted while this page was open (a secretary may
  // delete a show with no money on record). Entries cannot be created under a
  // deleted show, so the full charge waits for refund approval.
  if (showFees.deleted_at) {
    console.error(
      `CRITICAL: paid session ${session.id} for cart ${cartId} of deleted show ${cart.show_id}`
    );
    await queueUnfulfilledCharge(session, {
      reason: 'show_deleted',
      cartId,
      showId: cart.show_id ?? null,
      detail: { show_deleted_at: showFees.deleted_at },
      chargedCents: freshTotalCents,
      copy: showDeletedChargeAlert({ sessionId: session.id, cartId }),
    });
    return;
  }

  // Fail closed if any cart item's class was filtered out (cross-show class_id).
  // A missing class produces trial_id: null entries and distorts payout math.
  // !classRows above catches null; this catches a partial result (truthy array
  // with fewer rows than classIds).
  const classRowIds = new Set(classRows.map((c: { id: string }) => c.id));
  const missingClassIds = classIds.filter((id: string) => !classRowIds.has(id));
  if (missingClassIds.length > 0) {
    console.error(
      `CRITICAL: ${missingClassIds.length} class(es) not found in show ${cart.show_id} ` +
        `for cart ${cartId} — possible cross-show class_id: ${missingClassIds.join(', ')}`
    );
    await queueUnfulfilledCharge(session, {
      reason: 'cart_classes_not_in_show',
      cartId,
      showId: cart.show_id ?? null,
      detail: { missing_class_ids: missingClassIds },
      chargedCents: freshTotalCents,
      copy: cartClassesNotInShowChargeAlert({
        sessionId: session.id,
        cartId,
        missingClassIds: missingClassIds.map(String),
      }),
    });
    return;
  }

  const feeByClass = new Map<string, number | string | null>(
    classRows.map((c: { id: string; entry_fee: number | string | null }) => [c.id, c.entry_fee])
  );
  // Validate the platform fee against the rate STAMPED on the session at
  // checkout, not a live read — stripe-checkout now charges from the
  // platform_settings row, and a site admin changing that rate between charge
  // and webhook must not make this reject a correctly-charged session (which
  // would leave the exhibitor paid with no entries). Fall back to the env var
  // for sessions created before the stamp existed.
  // The flat component and the floor read back as 0 when the stamp is ABSENT
  // (decodeStampedPlatformFeeRates), never from env or the live row: a session
  // created before those columns existed was charged percentage-only, and
  // re-validating it against a live non-zero flat would reject a correctly
  // charged payment — exhibitor paid, no entries.
  const stampedFeeRates = decodeStampedPlatformFeeRates(
    freshSession.metadata,
    Deno.env.get('PLATFORM_FEE_PERCENT')
  );
  // MYK9-2036: a VERSIONED session is verified against the prices Stripe recorded
  // when it was opened (its line items, _shared/cartPriceSnapshot.ts): each stored
  // line fee against its own snapshot line, the entry details each price was sold
  // for, the service-fee line and the captured total. It is never re-priced, so
  // this webhook reads no clock for it and the day-of tier starting at midnight
  // (after Pay, or before a retried delivery) cannot refuse it. A failed line-item
  // read THROWS: 5xx, the cart unclaimed, no refund request, Stripe redelivers. An
  // unversioned session (opened before this shipped) keeps the re-price below.
  const verdict = await verifyPaidCartCharge(
    {
      loadLineItems: () => loadCartPriceSnapshotLineItems(stripe.checkout.sessions, session.id),
      repriceTotal: async () => {
        const nowIso = paidAtIso;
        // MYK9-879: priced per LINE, not per class, because the junior-handler
        // declaration is per line. A Finish Payment line is priced from its entry's
        // stored record, a new line from the exhibitor's declaration; no date of birth
        // or dog ownership is read. The same function stripe-checkout charged from.
        const pricingItems = (
          cart.items as {
            id: string;
            dog_id: string;
            class_id: string;
            entry_id: string | null;
            junior_fee_declared: boolean | null;
          }[]
        ).map(i => ({ ...i, class_entry_fee: feeByClass.get(i.class_id) ?? null }));
        const { stored: storedJunior, error: storedJuniorError } = await loadStoredEntryJunior(
          supabase,
          pricingItems
        );
        // MYK9-2338: the cart is untouched, so a failed read throws and Stripe retries.
        throwIfDbError(storedJuniorError, `Could not read stored junior fees for cart ${cartId}`);
        const authoritativeByItem = priceCartItems(
          {
            ...showFees,
            timezone: showTimeZoneFromTrials(showFees.trials as ShowTrialZoneRow[] | null),
          },
          pricingItems,
          storedJunior,
          nowIso
        );
        const authoritativeSubtotal = pricingItems.reduce(
          (sum, i) => sum + (authoritativeByItem.get(i.id) ?? 0),
          0
        );
        return {
          expectedCents:
            authoritativeSubtotal +
            calculatePlatformFeeCents(authoritativeSubtotal, stampedFeeRates),
          lineAmounts: Object.fromEntries(
            (cart.items as { id: string; entry_fee_cents: number }[]).map(item => [
              item.id,
              authoritativeByItem.get(item.id) ?? item.entry_fee_cents,
            ])
          ),
        };
      },
    },
    {
      sessionMetadata: freshSession.metadata,
      items: cart.items as CartSnapshotItem[],
      freshTotalCents,
      platformFeeRates: stampedFeeRates,
    }
  );
  if (!verdict.ok) {
    console.error(
      `CRITICAL: paid total ${freshTotalCents}¢ does not match ` +
        (verdict.snapshotMismatch
          ? `the prices recorded at checkout (${verdict.snapshotMismatch})`
          : `authoritative pricing ${verdict.expectedCents}¢`) +
        ` for cart ${cartId} — entries NOT created`
    );
    await queueUnfulfilledCharge(session, {
      reason: 'paid_amount_mismatch',
      cartId,
      showId: cart.show_id ?? null,
      detail: verdict.detail,
      chargedCents: freshTotalCents,
      copy: paidAmountMismatchChargeAlert({
        sessionId: session.id,
        chargedCents: freshTotalCents,
        authoritativeCents: verdict.expectedCents,
        recordedCents: verdict.recordedCents,
        snapshotMismatch: verdict.snapshotMismatch,
      }),
    });
    return;
  }

  // MYK9-964: hold the cart and snapshot its lines (begin_cart_fulfillment),
  // record every line's outcome, then close the latch LAST with the order and
  // the cart-overflow refund request (cartFulfillment.ts). Expiry is already
  // enforced in pure code by sessionMatchesCart above, on the same cart read.
  const paymentIntentId = extractPaymentIntentId(session.payment_intent);
  if (!paymentIntentId) {
    console.error(`CRITICAL: paid session ${session.id} for cart ${cartId} has no payment intent`);
    await alertAdmin(
      'Paid checkout has no payment intent — entries NOT created',
      `<p>Checkout session <code>${session.id}</code> was PAID for cart <code>${cartId}</code>,
       but Stripe reported no payment intent, so nothing could be recorded against it. No
       entries were created and the cart is untouched.</p>
       <p>Look this checkout up in the Stripe dashboard to see whether money was taken, then ask
       a developer to finish it. Sending the notice again will not help, because it carries no
       payment.</p>`,
      { source: 'stripe-webhook', dedupeKey: `paid-checkout-no-intent-${session.id}` }
    );
    return;
  }

  // MYK9-2036: a versioned session's line amounts are Stripe's line items.
  const begun = await beginCartFulfillment(refundQueueDeps, {
    cartId,
    sessionId: session.id,
    paymentIntentId,
    lineAmounts: verdict.lineAmounts,
  });
  if (begun.outcome === 'completed') {
    // Only a racing first delivery lands here: a redelivery after the latch is
    // replayed at the entry (handleCheckoutCompleted).
    console.log(`Cart ${cartId} already fulfilled for session ${session.id} — skipping`);
    return;
  }
  if (begun.outcome === 'not_claimable') {
    await handleUnclaimableCart({
      session,
      cartId,
      showId: cart.show_id ?? null,
      cartStatus: begun.cartStatus,
      freshTotalCents,
    });
    return;
  }

  await fulfillCartRun({
    session,
    cartId,
    showId: cart.show_id,
    exhibitorPersonId: cart.exhibitor?.person_id ?? null,
    paymentIntentId,
    freshTotalCents,
    stampedFeeRates,
  });
}
