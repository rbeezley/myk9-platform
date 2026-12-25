/**
 * MYK9-3509: where a payment link (a secretary's Request payment, or a waitlist offer) sends the
 * payer back to, and what the show page says when they arrive.
 *
 * The return lands on the show's PUBLIC page, not /checkout/success: a payment link is often paid
 * by someone who is not signed in (a mailed-in exhibitor, a link opened on another device), and
 * the checkout pages sit behind sign-in. The Stripe session id rides along so a signed-in payer
 * gets the verified answer; a signed-out one gets wording that claims only what Stripe's redirect
 * itself proves.
 */

import { type CheckoutVerificationResult, STRIPE_CHECKOUT_SESSION_ID_TOKEN } from '@/lib/stripe';

export type PaymentLinkReturnOutcome = 'success' | 'cancelled';

export interface PaymentLinkReturn {
  outcome: PaymentLinkReturnOutcome;
  /** The Stripe Checkout session, when the return URL carried a real one. */
  sessionId: string | null;
}

export type PaymentLinkNotice =
  | { kind: 'checking' }
  | { kind: 'paid'; amountCents: number | null; confirmationNumber: string | null }
  | { kind: 'processing' }
  | { kind: 'refunding' }
  | { kind: 'refunded' }
  /** The order says the payment did not complete. */
  | { kind: 'notCharged' }
  /**
   * The payer came back from Stripe's success address, but this viewer cannot read the order.
   * The address alone proves nothing (it can be revisited or typed), so no verdict.
   */
  | { kind: 'returnedUnverified' }
  /**
   * The payer came back from Stripe's cancel address, unverified: it is reachable after paying, so
   * it is no verdict either.
   */
  | { kind: 'leftUnverified' };

export const PAYMENT_LINK_RETURN_PARAM = 'payment';
export const PAYMENT_LINK_SESSION_PARAM = 'session_id';

/**
 * The success and cancel addresses for a payment link to `showId`. The session token is
 * concatenated, never passed through URLSearchParams: encoded braces stop Stripe filling it in
 * (see STRIPE_CHECKOUT_SESSION_ID_TOKEN). The cancel address carries it too, because Stripe's
 * cancel address is also reachable after a payment completed (MYK9-509).
 */
export function paymentLinkReturnUrls(
  origin: string,
  showId: string
): { successUrl: string; cancelUrl: string } {
  const showUrl = `${origin}/shows/${encodeURIComponent(showId)}`;
  const session = `${PAYMENT_LINK_SESSION_PARAM}=${STRIPE_CHECKOUT_SESSION_ID_TOKEN}`;
  return {
    successUrl: `${showUrl}?${PAYMENT_LINK_RETURN_PARAM}=success&${session}`,
    cancelUrl: `${showUrl}?${PAYMENT_LINK_RETURN_PARAM}=cancelled&${session}`,
  };
}

/** The payment-link return the URL describes, or null when it is not one. */
export function readPaymentLinkReturn(params: URLSearchParams): PaymentLinkReturn | null {
  const outcome = params.get(PAYMENT_LINK_RETURN_PARAM);
  if (outcome !== 'success' && outcome !== 'cancelled') return null;
  const rawSession = params.get(PAYMENT_LINK_SESSION_PARAM);
  // Links made before MYK9-3509 carry no session; an unfilled token is not a session either.
  const sessionId = rawSession && rawSession.startsWith('cs_') ? rawSession : null;
  return { outcome, sessionId };
}

/** What a viewer who cannot verify the order is told: no verdict either way (MYK9-509). */
export function unverifiedPaymentLinkNotice(outcome: PaymentLinkReturnOutcome): PaymentLinkNotice {
  return outcome === 'success' ? { kind: 'returnedUnverified' } : { kind: 'leftUnverified' };
}

/**
 * The notice for an order lookup. `showId` is the show the page is for: an order for another show
 * (a hand-combined address) is not this page's to describe.
 */
export function paymentLinkNoticeFor(
  outcome: PaymentLinkReturnOutcome,
  result: CheckoutVerificationResult,
  showId: string
): PaymentLinkNotice {
  // Any order-backed answer (paid, processing, refunded, failed) names its show.
  if (result.showId !== undefined && result.showId !== showId) {
    return unverifiedPaymentLinkNotice(outcome);
  }
  if (result.success) {
    if (result.checkoutOutcome === 'full_overflow_refund') {
      return result.refundStatus === 'issued' ? { kind: 'refunded' } : { kind: 'refunding' };
    }
    return {
      kind: 'paid',
      amountCents: result.totalAmountCents ?? null,
      confirmationNumber: result.confirmationNumber ?? null,
    };
  }
  switch (result.verificationStatus) {
    case 'processing':
      return { kind: 'processing' };
    case 'refunded':
      return { kind: 'refunded' };
    case 'failed':
      return { kind: 'notCharged' };
    default:
      // not_found / unavailable: this viewer cannot read the order (signed in as someone other
      // than the payer, or the webhook has not written it yet). No verdict.
      return unverifiedPaymentLinkNotice(outcome);
  }
}
