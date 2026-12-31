// Operator alert copy for money the platform OWES (Codex round 10 on #2689).
// Deno-free; refundRequests.ts and stripe-webhook build these alerts here so
// one declared list (REFUND_ALERT_BUILDERS) can be swept by a test.
//
// RULE: the approval queue is the only way a queued refund leaves the
// platform. No alert here may tell an operator to refund from the Stripe
// dashboard or "by hand": a dashboard refund carries no request metadata, so
// if a request exists (or is created later by a redelivery) an approval
// would refund the same money again. When nothing could be queued, the copy
// says how to get it INTO the queue; when money already moved, it points to
// Resolve without refund.

import { DEFAULT_SITE_URL } from './clubMoneyEmails.ts';

export interface AlertCopy {
  title: string;
  html: string;
}

/** Where a queued refund is approved: the one place the alert copy names. */
export const REFUND_APPROVAL_PLACE_HTML = `<a href="${DEFAULT_SITE_URL}/admin/payouts#waiting-for-you"><strong>Waiting for you</strong> on Payouts</a>`;

/** The admin Payouts page, for an alert about money a club is paid. */
export const ADMIN_PAYOUTS_LINK_HTML = `<a href="${DEFAULT_SITE_URL}/admin/payouts">Payouts page in admin</a>`;

/**
 * For a refund Stripe holds whose entries are not marked refunded. These paths
 * have not checked the refund's status, so nothing is marked until it succeeded.
 */
export function unmarkedRefundStepsHtml(markStep: string): string {
  return `Check the refund's status in the Stripe dashboard first. Once it shows succeeded, ${markStep} While it is pending, wait. If it failed or was canceled, mark nothing refunded and ask a developer.`;
}

/** Said when only a developer can queue the refund: no admin page does it. */
const NEEDS_DEVELOPER = 'No admin page can queue it, so ask a developer to.';

const DO_NOT_REFUND_IN_DASHBOARD =
  'Do NOT refund it from the Stripe dashboard: a dashboard refund carries no request, so an approval could refund the same money again.';

const QUEUE_IT_BY_HAND = `${NEEDS_DEVELOPER} Once it is queued, approve it under ${REFUND_APPROVAL_PLACE_HTML}. For the developer: once the amount is known, use <code>queue_payment_link_refund</code> (service role: session, payment intent, amount, reason).`;

export function dollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** A refund is owed but the payment intent or amount is missing, so nothing was queued. */
export function queueMissingInputsAlert(input: {
  summaryHtml: string;
  sessionId: string;
  paymentIntentId: string | null;
  amountCents: number | null;
}): AlertCopy {
  return {
    title: 'Refund owed but not queued: payment intent or amount missing',
    html: `<p>${input.summaryHtml}</p>
     <p>A refund is owed for Checkout Session <code>${input.sessionId}</code>, but the
     payment intent or amount is missing (payment intent
     <code>${input.paymentIntentId ?? 'unknown'}</code>, amount
     <code>${input.amountCents ?? 'unknown'}</code>), so nothing was queued.</p>
     <p>${DO_NOT_REFUND_IN_DASHBOARD} ${QUEUE_IT_BY_HAND}</p>`,
  };
}

/** The idempotent queue write could not be confirmed after retries and a re-read. */
export function queueUnconfirmedAlert(input: {
  summaryHtml: string;
  kind: string;
  sessionId: string;
  paymentIntentId: string;
  amountCents: number;
  reason: string;
  message: string;
}): AlertCopy {
  return {
    title: 'Queueing a refund could not be confirmed — Stripe will retry',
    html: `<p>${input.summaryHtml}</p>
     <p>${dollars(input.amountCents)} USD is owed on payment intent
     <code>${input.paymentIntentId}</code> (session <code>${input.sessionId}</code>, kind
     <code>${input.kind}</code>, reason <code>${input.reason}</code>), but queueing it for
     approval could not be confirmed:</p>
     <pre>${input.message}</pre>
     <p>No money has been refunded. Stripe will send the payment notice again and the app
     will try to queue the refund again. ${DO_NOT_REFUND_IN_DASHBOARD} If this persists,
     check ${REFUND_APPROVAL_PLACE_HTML} for this
     session before doing anything else.</p>`,
  };
}

/** A paid abandoned cart with no payment intent or amount: nothing was queued. */
export function abandonedCartMissingInputsAlert(input: {
  sessionId: string;
  cartId: string;
}): AlertCopy {
  return {
    title: 'Paid abandoned cart not queued: payment intent or amount missing',
    html: `<p>Checkout session <code>${input.sessionId}</code> was PAID after cart
     <code>${input.cartId}</code> was abandoned, but the payment intent or amount is
     missing, so no refund request was queued and no entries were created.</p>
     <p>${DO_NOT_REFUND_IN_DASHBOARD} ${QUEUE_IT_BY_HAND}</p>`,
  };
}

// MYK9-964: a cart_overflow request is added to a checkout whose latch already
// closed by calling complete_cart_fulfillment again. It keeps the order it
// finds and inserts the request, idempotent on (session, kind).
const QUEUE_CART_OVERFLOW_BY_HAND = `${NEEDS_DEVELOPER} Once it is queued, approve it under ${REFUND_APPROVAL_PLACE_HTML}. For the developer: once the amount is known, use <code>complete_cart_fulfillment</code> (service role: the session, its existing <code>stripe_orders</code> row as <code>to_jsonb(o)</code>, the amount, reason <code>partial_no_service_lines</code>).`;

/** Unserved cart lines whose refundable amount could not be derived: nothing was queued. */
export function overflowNeedsManualAmountAlert(input: {
  sessionId: string;
  invalidCartItemIds: string[];
  missingLineIds: string[];
}): AlertCopy {
  return {
    title: 'Cart overflow refund needs a manual amount',
    html: `<p>Session <code>${input.sessionId}</code> has no-service cart items
     <code>${input.invalidCartItemIds.join(', ') || 'none'}</code>, but the webhook could not
     derive their refundable amount (lines
     <code>${input.missingLineIds.join(', ') || 'none'}</code>), so nothing was queued. The
     lines it could serve are recorded and the checkout is closed.</p>
     <p>Work out the no-service lines' entry fees plus the share of the service fee they
     caused: fee(all lines) − fee(served lines) (<code>cartOverflowRefundAmountCents</code>).
     ${DO_NOT_REFUND_IN_DASHBOARD} ${QUEUE_CART_OVERFLOW_BY_HAND}</p>`,
  };
}

/** Unserved cart lines with no payment intent or charged amount: nothing was queued. */
export function cartOverflowCannotRefundAlert(input: {
  sessionId: string;
  invalidCartItemIds: string[];
  reason: string;
}): AlertCopy {
  return {
    title: 'Cart overflow refund could not be queued',
    html: `<p>Session <code>${input.sessionId}</code> has no-service cart items
     <code>${input.invalidCartItemIds.join(', ') || 'none'}</code>, but no refund could be
     queued: <code>${input.reason}</code>. The lines it could serve are recorded and the
     checkout is closed.</p>
     <p>Find the payment in Stripe from the session. ${DO_NOT_REFUND_IN_DASHBOARD}
     ${QUEUE_CART_OVERFLOW_BY_HAND}</p>`,
  };
}

/** Payment-link entries that could not be honored, whose fees could not be derived. */
export function paymentLinkNeedsManualAmountAlert(input: {
  sessionId: string;
  invalidEntryIds: string[];
  missingFeeEntryIds: string[];
}): AlertCopy {
  return {
    title: 'Payment link refund needs a manual amount',
    html: `<p>Session <code>${input.sessionId}</code> was PAID and has invalid entries
     <code>${input.invalidEntryIds.join(', ')}</code>, but the webhook could not derive
     fees for <code>${input.missingFeeEntryIds.join(', ')}</code>, so nothing was
     queued.</p>
     <p>Work out the invalid entries' fees (never any of the service fee, MYK9-966).
     ${DO_NOT_REFUND_IN_DASHBOARD} ${QUEUE_IT_BY_HAND}</p>`,
  };
}

// MYK9-963: a paid cart checkout that created NOTHING is queued as an
// unfulfilled_charge request for the full charge. The builders below are the
// summary of its awaiting-approval alert (ensureRefundRequestAlert), one per
// reason; the missing-inputs one is raised when nothing could be queued.
const QUEUE_UNFULFILLED_BY_HAND = `${NEEDS_DEVELOPER} Once it is queued, approve it under ${REFUND_APPROVAL_PLACE_HTML}. For the developer: once the payment intent and amount are known, use <code>queue_unfulfilled_charge_refund</code> (service role: session, payment intent, the full amount charged, reason).`;

const QUEUED_IN_FULL = `No entries were created, so the full amount charged, service fee included, is queued under ${REFUND_APPROVAL_PLACE_HTML}.`;

/** The cart row is gone (reason no_cart). */
export function noCartChargeAlert(input: { sessionId: string; cartId: string }): AlertCopy {
  return {
    title: 'Paid checkout has no cart — refund awaiting approval',
    html: `Checkout session <code>${input.sessionId}</code> was PAID, but cart
     <code>${input.cartId}</code> no longer exists. ${QUEUED_IN_FULL} If the exhibitor
     confirms what they ordered and you enter it by hand instead, resolve the request
     without a refund.`,
  };
}

/**
 * The cart's show was deleted before this payment landed (reason show_deleted,
 * MYK9-3114): a secretary may delete a show with no money on record while a
 * Stripe page for it is still open.
 */
export function showDeletedChargeAlert(input: { sessionId: string; cartId: string }): AlertCopy {
  return {
    title: 'Paid checkout for a deleted show — refund awaiting approval',
    html: `Checkout session <code>${input.sessionId}</code> was PAID, but the show of cart
     <code>${input.cartId}</code> had been deleted. ${QUEUED_IN_FULL} If the show is
     restored and you enter the entries by hand instead, resolve the request without a refund.`,
  };
}

/** A cart class failed the show-membership filter (reason cart_classes_not_in_show). */
export function cartClassesNotInShowChargeAlert(input: {
  sessionId: string;
  cartId: string;
  missingClassIds: string[];
}): AlertCopy {
  return {
    title: 'Cart classes do not belong to show — refund awaiting approval',
    html: `Checkout session <code>${input.sessionId}</code> was PAID, but
     ${input.missingClassIds.length} class(es) in cart <code>${input.cartId}</code> did not
     pass the show-membership filter (<code>${input.missingClassIds.join(', ')}</code>). A
     cross-show class id may have been injected into the cart: investigate it before any
     manual re-entry. ${QUEUED_IN_FULL}`,
  };
}

/**
 * The charge disagrees with authoritative pricing (reason paid_amount_mismatch).
 * MYK9-2036: `snapshotMismatch` is set when a session was verified against the
 * prices Stripe recorded when it was opened; a fee change cannot cause that one.
 */
export function paidAmountMismatchChargeAlert(input: {
  sessionId: string;
  chargedCents: number;
  authoritativeCents: number | null;
  /** Snapshot only: the sum of Stripe's recorded line items, fee line included. */
  recordedCents?: number | null;
  snapshotMismatch?: string | null;
}): AlertCopy {
  if (input.snapshotMismatch) {
    // Two figures, each labelled for what it is: the recorded lines carry the
    // fee line Stripe holds, the expected total the stamped rate's fee.
    const figures = [
      input.recordedCents == null
        ? null
        : `Stripe's recorded lines add up to $${dollars(input.recordedCents)}`,
      input.authoritativeCents == null
        ? null
        : `at the stamped service-fee rate the charge should be $${dollars(input.authoritativeCents)}`,
    ].filter((figure): figure is string => figure !== null);
    const worth = figures.length === 0 ? '' : ` (${figures.join('; ')})`;
    return {
      title: 'Paid checkout does not match the prices it was opened with: refund awaiting approval',
      html: `Checkout session <code>${input.sessionId}</code> charged
     ${dollars(input.chargedCents)} USD, but the cart does not match the prices Stripe
     recorded when this checkout was opened${worth}: ${input.snapshotMismatch}. A fee change
     after checkout opened cannot cause this; the likely cause is a cart changed or tampered
     with after checkout started. The cart is untouched, so the exhibitor can check out
     again. ${QUEUED_IN_FULL}`,
    };
  }
  return {
    title: 'Paid amount disagrees with authoritative pricing — refund awaiting approval',
    html: `Checkout session <code>${input.sessionId}</code> charged
     ${dollars(input.chargedCents)} USD, but the show/class pricing says this cart is worth
     ${input.authoritativeCents == null ? 'an unknown amount in' : dollars(input.authoritativeCents)} USD. Benign cause: the show's fees changed (or the
     day-of-show fee tier started) between checkout and payment. Malicious cause: cart
     values were tampered with after checkout started. The cart is untouched, so the
     exhibitor can check out again. ${QUEUED_IN_FULL}`,
  };
}

/** The cart is no longer active on this session (reason cart_not_claimable). */
export function unclaimableCartChargeAlert(input: {
  sessionId: string;
  cartId: string;
  cartStatus: string | null;
}): AlertCopy {
  return {
    title: 'Possible duplicate entry payment — refund awaiting approval',
    html: `Checkout session <code>${input.sessionId}</code> was PAID for cart
     <code>${input.cartId}</code>, but the cart was no longer open for this checkout
     (status <code>${input.cartStatus ?? 'gone'}</code>), and this session has no order, no
     fulfillment run and no entries on its payment intent. Most likely the exhibitor was
     charged twice for one cart. ${QUEUED_IN_FULL} Before approving, confirm in the entries
     page that the cart's entries exist once, under the other payment.`,
  };
}

/** The cart changed or expired after this checkout started (reason stale_checkout). */
export function staleCheckoutChargeAlert(input: {
  sessionId: string;
  cartId: string;
  staleReason: string;
}): AlertCopy {
  return {
    title: 'Stale checkout payment — refund awaiting approval',
    html: `Checkout session <code>${input.sessionId}</code> was PAID, but cart
     <code>${input.cartId}</code> changed after that checkout started
     (${input.staleReason}). The exhibitor's cart is untouched and they can check out again
     normally. ${QUEUED_IN_FULL}`,
  };
}

/** A paid checkout that created nothing, with no payment intent or amount: nothing was queued. */
export function unfulfilledChargeMissingInputsAlert(input: {
  summaryHtml: string;
  sessionId: string;
  paymentIntentId: string | null;
  amountCents: number | null;
}): AlertCopy {
  return {
    title: 'Paid checkout created nothing; refund not queued: payment intent or amount missing',
    html: `<p>${input.summaryHtml}</p>
     <p>No entries were created for Checkout Session <code>${input.sessionId}</code>, but
     the payment intent or amount is missing (payment intent
     <code>${input.paymentIntentId ?? 'unknown'}</code>, amount
     <code>${input.amountCents ?? 'unknown'}</code>), so nothing was queued.</p>
     <p>${DO_NOT_REFUND_IN_DASHBOARD} ${QUEUE_UNFULFILLED_BY_HAND}</p>`,
  };
}

/**
 * True when text tells an operator to refund outside the approval queue
 * ("refund by hand", "refund it from the Stripe dashboard", ...). A sentence
 * that forbids it ("Do NOT refund it from the Stripe dashboard", "Never refund from
 * the Stripe dashboard") is fine.
 */
// "refund" + an optional object of up to three words ("it", "that amount",
// "the no-service portion") + an outside-the-queue way. "Check the refund in
// Stripe" has no object before "in" and so is not an instruction.
const MANUAL_REFUND_INSTRUCTION =
  /\brefund(?: (?:it|them|that|this|the|a)(?: [\w-]+){0,2})? (?:by hand|manually|from (?:the )?stripe|in the stripe dashboard)|dashboard refund is the complete fix/i;

export function instructsManualRefund(text: string): boolean {
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .split(/[.!?] /)
    .some(
      sentence =>
        MANUAL_REFUND_INSTRUCTION.test(sentence) && !/\b(?:do not|never)\b/i.test(sentence)
    );
}

/** The two subscriptions of a customer who holds a duplicate (MYK9-2497). */
export interface DuplicateSubscriptionIds {
  customerId: string;
  /** The newer live subscription: the one to refund and cancel. */
  duplicateSubscriptionId: string;
  /** The oldest live subscription: the one the customer keeps. */
  keptSubscriptionId: string;
}

/**
 * The summary of a duplicate whose refund IS queued: cancelling is safe now,
 * because the request already records what is owed.
 */
export function duplicateSubscriptionQueuedSummary(ids: DuplicateSubscriptionIds): string {
  return `Customer <code>${ids.customerId}</code> holds two live premium subscriptions. Keep <code>${ids.keptSubscriptionId}</code>. Cancel the newer one, <code>${ids.duplicateSubscriptionId}</code>, in the Stripe dashboard now, or it bills again at renewal. Cancel it immediately with no prorated refund or credit: the approval below returns its first invoice, and a credit from the cancel would pay it twice. Its first invoice is queued for a refund below.`;
}

/**
 * The cancel step in plain text, stored on the alert's detail so System Health
 * shows it, not only the email (Codex round 1 on #4959). System Health cuts
 * each prose value at 240 characters (alertDetailPlain.ts), so this stays one
 * short value of its own, never joined to another sentence (Codex round 2).
 */
export function duplicateSubscriptionCancelText(ids: DuplicateSubscriptionIds): string {
  return `Cancel ${ids.duplicateSubscriptionId} in the Stripe dashboard with no prorated refund or credit, or it bills again at renewal. Keep ${ids.keptSubscriptionId}.`;
}

/**
 * Why a duplicate's refund was not queued. nothing_charged: its first invoice
 * was paid at $0 (a trial). missing_charge: its checkout session, invoice,
 * payment intent or paid amount could not be found. other_request: another
 * open request already holds its session or payment intent.
 */
export type DuplicateNotQueuedReason = 'nothing_charged' | 'missing_charge' | 'other_request';

/** A duplicate subscription whose refund the webhook could not queue. */
export function duplicateSubscriptionNotQueuedAlert(
  input: DuplicateSubscriptionIds & {
    reason: DuplicateNotQueuedReason;
    sessionId: string | null;
    paymentIntentId: string | null;
  }
): AlertCopy {
  const summary = `Customer <code>${input.customerId}</code> holds two live premium subscriptions. Keep <code>${input.keptSubscriptionId}</code>; the newer one, <code>${input.duplicateSubscriptionId}</code>, is the duplicate.`;
  const queueByHand = `ask a developer to queue it, then approve it under ${REFUND_APPROVAL_PLACE_HTML}. For the developer: use <code>queue_duplicate_subscription_refund</code> (service role: subscription, checkout session, payment intent, amount).`;
  const ids = `(session <code>${input.sessionId ?? 'unknown'}</code>, payment intent <code>${input.paymentIntentId ?? 'unknown'}</code>)`;
  if (input.reason === 'nothing_charged') {
    return {
      title: 'Duplicate subscription: nothing charged yet, cancel it',
      html: `<p>${summary}</p>
     <p>Its first invoice charged nothing (a trial), so there is no refund to queue. Cancel
     it in the Stripe dashboard now, before it bills. If it was already charged, ${queueByHand}</p>`,
    };
  }
  const why =
    input.reason === 'other_request'
      ? `Another open refund request already holds its first payment ${ids}, so no second one was queued. Check ${REFUND_APPROVAL_PLACE_HTML} for it.`
      : `Its first charge could not be found ${ids}, so nothing was queued. Find its first paid invoice in Stripe and ${queueByHand}`;
  return {
    title: 'Duplicate subscription: refund not queued',
    html: `<p>${summary}</p>
     <p>${why}</p>
     <p>Cancel the duplicate once its refund is queued, or it bills again at renewal, with
     no prorated refund or credit. ${DO_NOT_REFUND_IN_DASHBOARD}</p>`,
  };
}

/**
 * The declared list the copy sweep test runs: every builder above, with
 * sample input. Adding a builder without listing it here fails that test.
 */
export const REFUND_ALERT_BUILDERS: Record<string, () => AlertCopy> = {
  queueMissingInputsAlert: () =>
    queueMissingInputsAlert({
      summaryHtml: 'Summary.',
      sessionId: 'cs_1',
      paymentIntentId: null,
      amountCents: null,
    }),
  queueUnconfirmedAlert: () =>
    queueUnconfirmedAlert({
      summaryHtml: 'Summary.',
      kind: 'entry_payment_link',
      sessionId: 'cs_1',
      paymentIntentId: 'pi_1',
      amountCents: 1500,
      reason: 'partial_invalid_entries',
      message: 'timeout',
    }),
  abandonedCartMissingInputsAlert: () =>
    abandonedCartMissingInputsAlert({ sessionId: 'cs_1', cartId: 'cart-1' }),
  paymentLinkNeedsManualAmountAlert: () =>
    paymentLinkNeedsManualAmountAlert({
      sessionId: 'cs_1',
      invalidEntryIds: ['e-1'],
      missingFeeEntryIds: ['e-1'],
    }),
  overflowNeedsManualAmountAlert: () =>
    overflowNeedsManualAmountAlert({
      sessionId: 'cs_1',
      invalidCartItemIds: ['ci-1'],
      missingLineIds: ['ci-1'],
    }),
  noCartChargeAlert: () => noCartChargeAlert({ sessionId: 'cs_1', cartId: 'cart-1' }),
  cartClassesNotInShowChargeAlert: () =>
    cartClassesNotInShowChargeAlert({
      sessionId: 'cs_1',
      cartId: 'cart-1',
      missingClassIds: ['c-9'],
    }),
  paidAmountMismatchChargeAlert: () =>
    paidAmountMismatchChargeAlert({
      sessionId: 'cs_1',
      chargedCents: 3210,
      authoritativeCents: 3000,
    }),
  unclaimableCartChargeAlert: () =>
    unclaimableCartChargeAlert({ sessionId: 'cs_1', cartId: 'cart-1', cartStatus: 'submitted' }),
  showDeletedChargeAlert: () => showDeletedChargeAlert({ sessionId: 'cs_1', cartId: 'cart-1' }),
  staleCheckoutChargeAlert: () =>
    staleCheckoutChargeAlert({ sessionId: 'cs_1', cartId: 'cart-1', staleReason: 'cart changed' }),
  unfulfilledChargeMissingInputsAlert: () =>
    unfulfilledChargeMissingInputsAlert({
      summaryHtml: 'Summary.',
      sessionId: 'cs_1',
      paymentIntentId: null,
      amountCents: null,
    }),
  cartOverflowCannotRefundAlert: () =>
    cartOverflowCannotRefundAlert({
      sessionId: 'cs_1',
      invalidCartItemIds: ['ci-1'],
      reason: 'missing_payment_intent',
    }),
  duplicateSubscriptionNotQueuedAlert: () =>
    duplicateSubscriptionNotQueuedAlert({
      customerId: 'cus_1',
      duplicateSubscriptionId: 'sub_new',
      keptSubscriptionId: 'sub_old',
      reason: 'missing_charge',
      sessionId: null,
      paymentIntentId: null,
    }),
};
