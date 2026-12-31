import { supabase } from './supabase';
import { products, annualPriceId } from '../stripe-config';
import { isOverflowRefundSettled } from '@/features/payments/orderRefundReconciliation';
import { rememberCheckoutHold } from '@/features/payments/checkoutHold';

/**
 * Create a Stripe checkout session for subscription or one-time payment
 */
export async function createCheckoutSession(priceId: string, mode: 'payment' | 'subscription') {
  // The annual price lives outside `products` (env-driven, optional); without
  // this branch the PricingPage annual toggle could never check out (PR #625).
  const isKnownPrice =
    priceId === annualPriceId || Object.values(products).some(p => p.priceId === priceId);

  if (!isKnownPrice) {
    throw new Error('Invalid price ID');
  }

  const { data, error } = await supabase.functions.invoke('stripe-checkout', {
    body: {
      price_id: priceId,
      // /subscription is the registered route — `/success` never existed and
      // 404'd every new subscriber (2026-06-10 walkthrough finding).
      success_url: `${window.location.origin}/subscription?checkout=success`,
      cancel_url: `${window.location.origin}/pricing-page`,
      mode,
    },
  });

  if (error) {
    // Keep the server's reason code (e.g. `premium_included`, MYK9-2598) so the
    // Pricing page can tell "everything is included" from a failed checkout.
    const parsed = await readEdgeFunctionError(error);
    throw new CheckoutSessionError(
      parsed.message ?? (error.message || 'Failed to create checkout session'),
      parsed.status,
      parsed.code,
      parsed.message !== null
    );
  }

  if (!data?.url) {
    throw new Error('No checkout URL returned');
  }

  window.location.href = data.url;
}

/**
 * A checkout failure that carries the server's HTTP status alongside its
 * message, so callers can react to the specific failure (re-hydrating the cart
 * on a 409 re-pricing) instead of showing one generic retry.
 */
export class CheckoutSessionError extends Error {
  readonly status: number | null;
  /** The server's machine-readable reason, when it sent one. */
  readonly code: string | null;
  /**
   * True only when `message` is the sentence stripe-checkout put in its JSON body.
   * A transport or library message never sets it (MYK9-1823).
   */
  readonly fromServerBody: boolean;

  constructor(
    message: string,
    status: number | null = null,
    code: string | null = null,
    fromServerBody = false
  ) {
    super(message);
    this.name = 'CheckoutSessionError';
    this.status = status;
    this.code = code;
    this.fromServerBody = fromServerBody;
  }
}

/**
 * stripe-checkout runs one checkout per cart at a time (MYK9-1012). A Pay that
 * arrives while another is still starting (a second tab, a double submit) is
 * answered with this code instead of running alongside; it settles within a
 * second or two, so the client waits once and asks again, which then picks up
 * the page the first request opened.
 */
export const CHECKOUT_IN_PROGRESS_CODE = 'checkout_in_progress';
export const CHECKOUT_IN_PROGRESS_RETRY_MS = 2000;

/**
 * Pull the status and server-authored message out of a supabase-js function
 * error. Returns nulls rather than throwing: a failure to parse the failure
 * must never replace the original error with a parsing error.
 */
async function readEdgeFunctionError(
  error: unknown
): Promise<{ status: number | null; message: string | null; code: string | null }> {
  const context = (error as { context?: unknown })?.context;
  if (!context || typeof context !== 'object') return { status: null, message: null, code: null };

  const response = context as { status?: number; json?: () => Promise<unknown> };
  const status = typeof response.status === 'number' ? response.status : null;

  if (typeof response.json !== 'function') return { status, message: null, code: null };

  try {
    const body = (await response.json()) as { error?: unknown; code?: unknown } | null;
    const message = typeof body?.error === 'string' && body.error.trim() ? body.error : null;
    const code = typeof body?.code === 'string' ? body.code : null;
    return { status, message, code };
  } catch {
    return { status, message: null, code: null };
  }
}

/**
 * Stripe substitutes the checkout session id into `success_url` wherever it
 * finds this token — and ONLY in its literal, unencoded form.
 *
 * It must never be routed through `URLSearchParams`, which percent-encodes the
 * braces to `%7BCHECKOUT_SESSION_ID%7D`. Stripe does not recognise that and
 * returns the URL verbatim, so the confirmation page queries `stripe_orders`
 * for a session id of literally `{CHECKOUT_SESSION_ID}`, finds nothing, and
 * tells an exhibitor whose card has already been charged that their payment
 * cannot be found — permanently, since no re-check can ever match.
 *
 * MYK9-294: reproduced 2026-09-05 with a real sandbox payment. The order row
 * was committed 54 ms after the charge; the page still read "Payment Not Found
 * Yet" 100 s later. `docs/roles/exhibitor.md` calls silence after payment the
 * scariest state for this role, and this is worse than silence.
 *
 * Pinned by `stripe.test.ts`.
 */
export const STRIPE_CHECKOUT_SESSION_ID_TOKEN = '{CHECKOUT_SESSION_ID}';

/**
 * Create a Stripe checkout session for entry cart payment
 *
 * @param cartId - The ID of the entry cart to checkout
 * @returns Promise that resolves when redirect happens, or throws on error
 */
export async function createEntryCheckoutSession(
  cartId: string,
  options?: {
    splitCheckoutId?: string;
    showId?: string;
    /**
     * MYK9-2340: the ids of the lines on screen at Pay. stripe-checkout refuses
     * (409, cart changed) when the cart's rows are not exactly these.
     */
    expectedItemIds?: readonly string[];
    /**
     * MYK9-3891: runs after the page is opened (its spots held) and before the redirect. False
     * stops the redirect; the page and its hold are left to the caller's cleanup or to lapse.
     */
    beforeRedirect?: () => Promise<boolean>;
  }
): Promise<boolean> {
  if (!cartId) {
    throw new Error('Cart ID is required');
  }

  // Every real value goes through URLSearchParams so it stays correctly
  // encoded; the session-id token is concatenated separately so its braces
  // survive. Do not fold the two together — see
  // STRIPE_CHECKOUT_SESSION_ID_TOKEN for what that costs.
  const extraParams = new URLSearchParams();

  if (options?.splitCheckoutId) {
    extraParams.set('split', options.splitCheckoutId);
  }

  const extraQuery = extraParams.toString();
  const cancelParams = new URLSearchParams();
  if (options?.showId) cancelParams.set('show', options.showId);
  const cancelQuery = cancelParams.toString();
  const successUrl =
    `${window.location.origin}/checkout/success` +
    `?session_id=${STRIPE_CHECKOUT_SESSION_ID_TOKEN}` +
    (extraQuery ? `&${extraQuery}` : '');

  const invokeCheckout = () =>
    supabase.functions.invoke('stripe-checkout', {
      body: {
        mode: 'entry',
        cart_id: cartId,
        ...(options?.expectedItemIds ? { expected_item_ids: options.expectedItemIds } : {}),
        success_url: successUrl,
        // The SAME literal token as `success_url`, for the same reason and one
        // more: Stripe's cancel_url is also reachable AFTER a payment completes
        // (the exhibitor hits Back from the receipt, or re-opens a stale tab).
        // Without a session id the cancel page has no way to tell that apart
        // from a genuine abandonment and tells someone whose card was charged
        // that their payment was cancelled, one click from paying again
        // (MYK9-509). Concatenated, never through URLSearchParams — see
        // STRIPE_CHECKOUT_SESSION_ID_TOKEN for what encoding the braces costs.
        //
        // MYK9-1673: also carries the checkout's own show, so a full-page return
        // does not have to guess it from storage another tab may have rewritten.
        cancel_url:
          `${window.location.origin}/checkout/cancel` +
          `?session_id=${STRIPE_CHECKOUT_SESSION_ID_TOKEN}` +
          (cancelQuery ? `&${cancelQuery}` : ''),
      },
    });

  let { data, error } = await invokeCheckout();
  let parsed = error ? await readEdgeFunctionError(error) : null;
  if (parsed?.code === CHECKOUT_IN_PROGRESS_CODE) {
    // Another request is starting checkout for this cart. Wait for it once;
    // the retry then picks up the page it opened.
    await new Promise(resolve => setTimeout(resolve, CHECKOUT_IN_PROGRESS_RETRY_MS));
    ({ data, error } = await invokeCheckout());
    parsed = error ? await readEdgeFunctionError(error) : null;
  }

  if (error && parsed) {
    // supabase.functions.invoke reports every non-2xx as a FunctionsHttpError
    // whose `.message` is the generic "Edge Function returned a non-2xx status
    // code" - the server's actual message lives in the JSON body, reachable
    // only through `.context`. Without reading it, three genuinely different
    // and genuinely actionable failures (409 fees were re-priced, 403 the club
    // has no payout account, 401 session expired) all reached the exhibitor as
    // one dead-end "try again", and the 409 case retried forever because the
    // client kept re-sending the same stale cart.
    if (
      parsed.status === 401 ||
      error.message?.includes('401') ||
      error.message?.includes('auth')
    ) {
      throw new CheckoutSessionError('Session expired. Please sign in again.', 401);
    }
    if (parsed.message) {
      throw new CheckoutSessionError(parsed.message, parsed.status, parsed.code, true);
    }
    throw new CheckoutSessionError(
      error.message || 'Failed to create checkout session',
      parsed.status
    );
  }

  if (!data?.url) {
    throw new Error('myK9Show did not return a checkout link');
  }

  // MYK9-1012: the spots are held until the page expires. Remembered across
  // the round trip so a return from an expired page can say the hold ended.
  rememberCheckoutHold(data.sessionId, data.holdExpiresAt);

  if (options?.beforeRedirect && !(await options.beforeRedirect())) return false;

  // Redirect to Stripe Checkout
  window.location.href = data.url;
  return true;
}

/**
 * Verify a completed checkout session
 * Used on the success page to confirm payment and get order details
 *
 * @param sessionId - The Stripe checkout session ID
 * @returns Order details including entry IDs
 */
export type CheckoutVerificationResult =
  | {
      success: true;
      verificationStatus: 'succeeded';
      checkoutOutcome?: 'paid_entries' | 'full_overflow_refund';
      orderId?: string;
      entryIds?: string[];
      showId?: string;
      showName?: string;
      cartId?: string;
      totalAmountCents?: number;
      refundAmount?: number;
      refundStatus?: 'issued' | 'processing';
      confirmationNumber?: string;
      paymentReference?: string;
    }
  | {
      success: false;
      verificationStatus: 'processing' | 'not_found' | 'failed' | 'refunded' | 'unavailable';
      error: string;
      /** The order's show, when an order was found (MYK9-3509: a page checks it is its own). */
      showId?: string;
    };

function getOrderCartId(metadata: unknown): string | undefined {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return undefined;
  const cartId = (metadata as Record<string, unknown>).cart_id;
  return typeof cartId === 'string' ? cartId : undefined;
}

function paymentReferenceField(id: string | null | undefined): { paymentReference?: string } {
  return id ? { paymentReference: id } : {};
}

export async function verifyCheckoutSession(
  sessionId: string
): Promise<CheckoutVerificationResult> {
  if (!sessionId) {
    return {
      success: false,
      verificationStatus: 'unavailable',
      error: 'No checkout session was provided.',
    };
  }

  const session = await supabase.auth.getSession();
  const accessToken = session.data.session?.access_token;

  if (!accessToken) {
    return {
      success: false,
      verificationStatus: 'unavailable',
      error: 'Please sign in to check your payment status.',
    };
  }

  // The webhook commits through service_role. Use the owner-scoped RPC so a
  // freshly committed order is read from the primary instead of a lagging
  // PostgREST table-read path (MYK9-294).
  const { data: orderRows, error } = await supabase.rpc('get_my_checkout_order', {
    p_session_id: sessionId,
  });
  const order = orderRows?.[0];

  if (!order) {
    if (!error || error.code === 'PGRST116') {
      // No visible order row. Right after payment this usually means the
      // webhook hasn't written it yet — but it is ALSO what a viewer signed
      // in to the wrong account (RLS hides the row) or a bogus session id
      // sees, and those never resolve. Report it distinctly so the page can
      // stop calling permanent states "still processing" (MYK9-207).
      return {
        success: false,
        verificationStatus: 'not_found',
        error: "We can't find this payment on this account yet.",
      };
    }

    return {
      success: false,
      verificationStatus: 'unavailable',
      error: 'We could not check your payment status right now.',
    };
  }

  if (error) {
    return {
      success: false,
      verificationStatus: 'unavailable',
      error: 'We could not check your payment status right now.',
    };
  }

  const overflowRefund = getFullOverflowRefund(order.metadata);
  if (overflowRefund && (order.status === 'refunded' || order.status === 'succeeded')) {
    const cartId = getOrderCartId(order.metadata);
    return {
      success: true,
      verificationStatus: 'succeeded',
      checkoutOutcome: 'full_overflow_refund',
      orderId: order.id,
      entryIds: [],
      ...(order.show_id != null && { showId: order.show_id }),
      ...(order.show_name && { showName: order.show_name }),
      ...(cartId !== undefined && { cartId }),
      ...(order.amount_cents != null && { totalAmountCents: order.amount_cents }),
      ...(overflowRefund.amountCents != null && { refundAmount: overflowRefund.amountCents }),
      refundStatus: await overflowRefundStatus(order, overflowRefund.amountCents),
      ...paymentReferenceField(order.stripe_payment_intent_id),
    };
  }

  if (order.status === 'pending' || order.status === 'processing') {
    return {
      success: false,
      verificationStatus: 'processing',
      error: 'Your payment is still processing.',
      ...(order.show_id != null && { showId: order.show_id }),
    };
  }

  if (order.status === 'refunded') {
    return {
      success: false,
      verificationStatus: 'refunded',
      error: 'Your payment was refunded.',
      ...(order.show_id != null && { showId: order.show_id }),
    };
  }

  if (order.status === 'failed' || order.status === 'cancelled') {
    const terminalMessage =
      order.status === 'cancelled'
        ? 'Your payment was cancelled.'
        : 'Your payment was not completed.';

    return {
      success: false,
      verificationStatus: 'failed',
      error: terminalMessage,
      ...(order.show_id != null && { showId: order.show_id }),
    };
  }

  if (order.status !== 'succeeded') {
    return {
      success: false,
      verificationStatus: 'unavailable',
      error: 'We could not confirm your payment status right now.',
    };
  }

  const cartId = getOrderCartId(order.metadata);

  return {
    success: true,
    verificationStatus: 'succeeded',
    checkoutOutcome: 'paid_entries',
    orderId: order.id,
    entryIds: order.entry_ids || [],
    ...(order.show_id != null && { showId: order.show_id }),
    ...(order.show_name && { showName: order.show_name }),
    ...(cartId !== undefined && { cartId }),
    ...(order.amount_cents != null && { totalAmountCents: order.amount_cents }),
    ...(order.confirmation_number && { confirmationNumber: order.confirmation_number }),
    ...paymentReferenceField(order.stripe_payment_intent_id),
  };
}

/**
 * "Issued" follows the refund, not the order status: an entry-fee refund keeps
 * the service fee, so the order stays 'succeeded' after it settles (MYK9-966).
 * The refund totals come from the order row (owner-scoped RLS); unreadable
 * reads as still processing, never as issued.
 */
async function overflowRefundStatus(
  order: { id: string; status: string; amount_cents: number | null },
  owedCents: number | null
): Promise<'issued' | 'processing'> {
  if (order.status === 'refunded') return 'issued';
  try {
    const { data, error } = await supabase
      .from('stripe_orders')
      .select('refunded_cents, make_whole_refunded_cents')
      .eq('id', order.id)
      .maybeSingle();
    if (error || !data) return 'processing';
    const settled = isOverflowRefundSettled(
      {
        amountCents: order.amount_cents ?? 0,
        status: order.status,
        refundedCents: data.refunded_cents ?? 0,
        makeWholeRefundedCents: data.make_whole_refunded_cents ?? 0,
      },
      owedCents
    );
    return settled ? 'issued' : 'processing';
  } catch {
    return 'processing';
  }
}

function getFullOverflowRefund(metadata: unknown): { amountCents: number | null } | null {
  if (!metadata || typeof metadata !== 'object') return null;

  const rawRefund = (metadata as { overflow_refund?: unknown }).overflow_refund;
  if (!rawRefund || typeof rawRefund !== 'object') return null;

  const refund = rawRefund as { action?: unknown; reason?: unknown; amount_cents?: unknown };
  if (refund.action !== 'refund' || refund.reason !== 'full_make_whole') return null;

  return {
    amountCents: typeof refund.amount_cents === 'number' ? refund.amount_cents : null,
  };
}
