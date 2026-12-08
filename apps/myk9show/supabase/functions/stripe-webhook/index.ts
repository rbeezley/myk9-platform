import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { createWebhookRequestHandler } from './webhookHandler.ts';
import { routePaidSession } from './paidSessionEntry.ts';
import { paidAtIsoFromEvent } from './transientDbError.ts';
import {
  ensurePaymentLinkRefundAlert,
  ensureSessionRefundAlerts,
  type SessionRefundRequest,
} from '../_shared/refundRequests.ts';
import { sendPaymentLinkReceipt } from './paymentLinkReceipt.ts';
import {
  stripeWebhookSecret,
  stripeConnectWebhookSecret,
  stripe,
  refundQueueDeps,
  refundRequestsForSession,
  orderExistsForSession,
} from './webhookContext.ts';
import { handleRefundEvent, handleDisputeCreated } from './refundEvents.ts';
import { handleChargeRefunded } from './chargeRefunded.ts';
import { handleAccountUpdated, handleAccountDeauthorized } from './connectAccountEvents.ts';
import { handleEntryPaymentCompleted } from './entryPaymentCompleted.ts';
import { sendCartConfirmationOnce, paymentLinkReceiptGate } from './cartReceipts.ts';
import { handleEntryPaymentRequestCompleted } from './entryPaymentRequest.ts';
import {
  handleSubscriptionCheckoutCompleted,
  handleSubscriptionChange,
  handleInvoicePaid,
  handleInvoicePaymentFailed,
} from './subscriptionEvents.ts';

Deno.serve(
  createWebhookRequestHandler({
    verifyEvent: (body, signature, secret) =>
      stripe.webhooks.constructEventAsync(body, signature, secret),
    platformSecret: stripeWebhookSecret,
    connectSecret: stripeConnectWebhookSecret,
    dispatch: handleEvent,
    alertAdmin,
  })
);

async function handleEvent(event: Stripe.Event) {
  console.log(`Processing event: ${event.type}`);

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await handleCheckoutCompleted(
        event.data.object as Stripe.Checkout.Session,
        paidAtIsoFromEvent(event.created)
      );
      break;

    case 'checkout.session.async_payment_failed':
      console.log(
        `Async Checkout payment failed for session ${
          (event.data.object as Stripe.Checkout.Session).id
        } — entries remain pending`
      );
      break;

    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await handleSubscriptionChange(event.data.object as Stripe.Subscription);
      break;

    case 'invoice.paid':
      await handleInvoicePaid(event.data.object as Stripe.Invoice);
      break;

    case 'invoice.payment_failed':
      await handleInvoicePaymentFailed(event.data.object as Stripe.Invoice);
      break;

    case 'charge.refunded':
      await handleChargeRefunded(event.data.object as Stripe.Charge, event.id);
      break;

    case 'refund.failed':
    case 'refund.updated':
      await handleRefundEvent(event.data.object as Stripe.Refund);
      break;

    case 'charge.dispute.created':
      await handleDisputeCreated(event.data.object as Stripe.Dispute);
      break;

    case 'account.updated':
      // MYK9-2436: the payload is never written; Stripe's current account is.
      await handleAccountUpdated((event.data.object as Stripe.Account).id, event);
      break;

    case 'account.application.deauthorized':
      // data.object is the Application; the connected account id rides on event.account
      await handleAccountDeauthorized(event.account ?? undefined, event);
      break;

    default:
      console.log(`Unhandled event type: ${event.type}`);
  }
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session, paidAtIso: string) {
  const checkoutType = session.metadata?.type;
  console.log(`Checkout completed: ${session.id}, type: ${checkoutType}`);

  // An existing refund request or order means a redelivery (paidSessionEntry.ts):
  // no first-time validation runs; only the alert of an OPEN request is ensured.
  await routePaidSession<SessionRefundRequest>(
    { checkoutType, mode: session.mode ?? null },
    {
      findRequests: () => refundRequestsForSession(session.id),
      orderExists: () => orderExistsForSession(session.id),
      refundRequested: async requests => {
        console.log(
          `Session ${session.id} already has a refund request — redelivery, nothing to fulfill`
        );
        await ensureSessionRefundAlerts(refundQueueDeps, session.id, requests);
        if (checkoutType === 'entry') await sendCartConfirmationOnce(session);
        if (checkoutType === 'entry_payment_request') {
          await sendPaymentLinkReceipt(paymentLinkReceiptGate(session), session.id);
        }
      },
      alreadyFulfilled: async type => {
        console.log(`Session ${session.id} already has an order — redelivery, nothing to fulfill`);
        if (type === 'entry_payment_request') {
          await ensurePaymentLinkRefundAlert(refundQueueDeps, session.id);
          // MYK9-2681: a claim's receipt that did not go out the first time.
          await sendPaymentLinkReceipt(paymentLinkReceiptGate(session), session.id);
        }
        if (type === 'entry') await sendCartConfirmationOnce(session);
      },
      fulfillCart: () => handleEntryPaymentCompleted(session, paidAtIso),
      fulfillPaymentLink: () => handleEntryPaymentRequestCompleted(session),
      subscription: () => handleSubscriptionCheckoutCompleted(session),
      unexpectedPayment: () =>
        // MP-24: nothing client-facing can create a bare mode:'payment' session
        // anymore (stripe-checkout removed that mode) and the old handler here
        // recorded the UNVERIFIED payload amount_total into stripe_orders. If one
        // ever arrives it is unexpected — log loudly instead of recording it.
        console.error(
          `Unexpected untyped one-time payment session ${session.id} — no handler records it; investigate its origin`
        ),
    }
  );
}
