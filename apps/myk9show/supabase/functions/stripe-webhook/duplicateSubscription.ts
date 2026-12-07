// MYK9-2497: the webhook backstop for a second subscription (the narrow
// version the owner chose on 2026-12-06). stripe-checkout already refuses a
// second subscription and expires open ones (MYK9-2444/2449); two checkouts
// paid in the same second can still both complete.
//
// After a subscription checkout completes and syncs, the customer's live
// (active, trialing, past_due) subscriptions are read from Stripe. The OLDEST
// is kept; every newer one is a duplicate, and its first invoice is queued for
// a refund (queue_duplicate_subscription_refund, one request per duplicate,
// ever). Nothing here refunds, cancels or changes the tier: a site admin
// approves the refund and cancels the duplicate in Stripe, and the tier keeps
// following subscriptionSync.ts.
//
// Both completion events (the kept subscription's session and the
// duplicate's) can arrive after both subscriptions exist. Each finds the same
// duplicate; the request is keyed on it and carries ITS checkout session.
// Every alert is sent with skipEmailOnDuplicate, so the two events and any
// redelivery send one email. A queue write that cannot be confirmed THROWS
// (5xx) so Stripe redelivers; the "cancel it now" copy is only raised once the
// request is confirmed, because after a cancel the duplicate is no longer
// live and no redelivery would find it.
//
// Deno-free (structural Stripe types) so vitest drives every branch.

import { BLOCKING_SUBSCRIPTION_STATUSES } from '../_shared/existingSubscriptionGuard.ts';
import {
  duplicateSubscriptionCancelText,
  duplicateSubscriptionNotQueuedAlert,
  duplicateSubscriptionQueuedSummary,
  queueUnconfirmedAlert,
  type DuplicateNotQueuedReason,
  type DuplicateSubscriptionIds,
} from '../_shared/refundAlertCopy.ts';
import {
  ensureRefundRequestAlert,
  QUEUE_WRITE_ATTEMPTS,
  type RefundQueueDeps,
} from '../_shared/refundRequests.ts';

const SOURCE = 'stripe-webhook';
const KIND = 'duplicate_subscription';

type IdOrObject = string | { id: string } | null | undefined;

const idOf = (value: IdOrObject): string | null =>
  typeof value === 'string' ? value : (value?.id ?? null);

/** The subscription fields this reads (Stripe.Subscription). */
export interface RankedSubscription {
  id: string;
  status: string;
  /** Unix seconds (Stripe's `created`). */
  created: number;
}

/** The fields of the completed checkout session this reads. */
export interface CompletedSubscriptionSession {
  id: string;
  subscription?: IdOrObject;
  invoice?: IdOrObject;
}

/** The fields of an invoice this reads (Stripe API 2025-02-24 and earlier). */
export interface FirstInvoice {
  status: string | null;
  amount_paid: number;
  payment_intent?: IdOrObject;
}

export interface DuplicateLookupStripe {
  subscriptions: {
    list(params: {
      customer: string;
      status: 'all';
      limit: number;
      starting_after?: string;
    }): Promise<{ data: RankedSubscription[]; has_more: boolean }>;
  };
  checkout: {
    sessions: {
      list(params: {
        subscription: string;
        limit: number;
      }): Promise<{ data: Array<{ id: string; invoice?: IdOrObject }> }>;
    };
  };
  invoices: { retrieve(id: string): Promise<FirstInvoice> };
}

export interface DuplicateSubscriptionDeps {
  stripe: DuplicateLookupStripe;
  queue: RefundQueueDeps;
}

/**
 * queued / already_queued: the request exists (its alert was ensured; a
 * closed or approved one is not re-announced). Otherwise nothing was queued
 * and the not-queued alert says why.
 */
export type DuplicateSubscriptionOutcome = 'queued' | 'already_queued' | DuplicateNotQueuedReason;

interface QueueRow {
  outcome: string;
  refund_request_id: string | null;
  request_status: string | null;
  amount_cents: number | null;
  stripe_payment_intent_id: string | null;
  stripe_checkout_session_id: string | null;
}

/** What the stored alert says first for each not-queued reason. */
const NOT_QUEUED_TEXT: Record<DuplicateNotQueuedReason, string> = {
  nothing_charged: 'Nothing was charged on the duplicate yet (a trial), so no refund is owed.',
  missing_charge:
    'No refund was queued: its first charge could not be found. Queue that charge before cancelling.',
  other_request:
    'No refund was queued: another open request already holds its first payment. Check the refund queue before cancelling.',
};

const OUTCOMES: ReadonlySet<string> = new Set(['queued', 'already_queued', 'other_request']);

/** Every subscription the customer has, any status, following pagination. */
async function listAllSubscriptions(
  stripe: DuplicateLookupStripe,
  customerId: string
): Promise<RankedSubscription[]> {
  const all: RankedSubscription[] = [];
  let startingAfter: string | undefined;
  for (;;) {
    const page = await stripe.subscriptions.list({
      customer: customerId,
      status: 'all',
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    all.push(...page.data);
    const last = page.data[page.data.length - 1];
    if (!page.has_more || !last) return all;
    startingAfter = last.id;
  }
}

/**
 * The live subscriptions split into the one the customer keeps (the oldest,
 * by Stripe's created time, then id) and the duplicates (every newer one).
 * Both completion events see the same split, whichever arrives first.
 */
export function splitLiveSubscriptions<T extends RankedSubscription>(
  subscriptions: T[]
): { kept: T | null; duplicates: T[] } {
  const live = subscriptions
    .filter(sub => BLOCKING_SUBSCRIPTION_STATUSES.has(sub.status))
    .sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { kept: live[0] ?? null, duplicates: live.slice(1) };
}

/** The duplicate's own checkout session and first invoice. */
async function duplicateOrigin(
  stripe: DuplicateLookupStripe,
  duplicateId: string,
  session: CompletedSubscriptionSession
): Promise<{ sessionId: string | null; invoiceId: string | null }> {
  if (idOf(session.subscription) === duplicateId) {
    return { sessionId: session.id, invoiceId: idOf(session.invoice) };
  }
  const { data } = await stripe.checkout.sessions.list({ subscription: duplicateId, limit: 1 });
  const origin = data[0];
  return { sessionId: origin?.id ?? null, invoiceId: idOf(origin?.invoice) };
}

async function callQueue(
  deps: RefundQueueDeps,
  args: Record<string, unknown>
): Promise<{ row: QueueRow | null; error: string }> {
  try {
    const result = await deps.rpc('queue_duplicate_subscription_refund', args);
    if (result.error) return { row: null, error: result.error.message };
    const data = Array.isArray(result.data) ? result.data[0] : result.data;
    const row = data && typeof data === 'object' ? (data as QueueRow) : null;
    return row && OUTCOMES.has(row.outcome)
      ? { row, error: '' }
      : { row: null, error: `unexpected answer: ${row?.outcome ?? 'no row returned'}` };
  } catch (err) {
    return { row: null, error: err instanceof Error ? err.message : String(err) };
  }
}

async function alertNotQueued(
  deps: RefundQueueDeps,
  ids: DuplicateSubscriptionIds,
  reason: DuplicateNotQueuedReason,
  sessionId: string | null,
  paymentIntentId: string | null
): Promise<DuplicateNotQueuedReason> {
  const copy = duplicateSubscriptionNotQueuedAlert({ ...ids, reason, sessionId, paymentIntentId });
  await deps.alertAdmin(copy.title, copy.html, {
    source: SOURCE,
    dedupeKey: `duplicate-subscription-${ids.duplicateSubscriptionId}-${reason}`,
    skipEmailOnDuplicate: true,
    detail: {
      kind: KIND,
      reason,
      // Two prose values, each under System Health's 240-character cap:
      // what happened first, then the cancel step (Codex round 2 on #4959).
      summary: NOT_QUEUED_TEXT[reason],
      message: duplicateSubscriptionCancelText(ids),
      duplicate_subscription_id: ids.duplicateSubscriptionId,
      kept_subscription_id: ids.keptSubscriptionId,
      stripe_customer_id: ids.customerId,
      checkout_session_id: sessionId,
      payment_intent_id: paymentIntentId,
    },
  });
  return reason;
}

/** Queue one duplicate's first invoice; throws when the write cannot be confirmed. */
async function queueOne(
  deps: DuplicateSubscriptionDeps,
  ids: DuplicateSubscriptionIds,
  session: CompletedSubscriptionSession
): Promise<DuplicateSubscriptionOutcome> {
  console.error(
    `CRITICAL: customer ${ids.customerId} has duplicate subscription ${ids.duplicateSubscriptionId} (keeping ${ids.keptSubscriptionId})`
  );
  const { sessionId, invoiceId } = await duplicateOrigin(
    deps.stripe,
    ids.duplicateSubscriptionId,
    session
  );
  const invoice = invoiceId ? await deps.stripe.invoices.retrieve(invoiceId) : null;
  // A first invoice still being paid (a delayed payment method) has nothing to
  // refund YET, and an alert now would invite a cancel that hides the
  // duplicate from every later delivery: answer 5xx, so Stripe redelivers
  // once it settles.
  if (invoice && (invoice.status === 'draft' || invoice.status === 'open')) {
    throw new Error(
      `Duplicate subscription ${ids.duplicateSubscriptionId}: its first invoice is ${invoice.status}; Stripe will retry`
    );
  }
  const paymentIntentId = idOf(invoice?.payment_intent);
  if (invoice?.status === 'paid' && invoice.amount_paid === 0) {
    return alertNotQueued(deps.queue, ids, 'nothing_charged', sessionId, paymentIntentId);
  }
  const amountCents =
    invoice && Number.isInteger(invoice.amount_paid) && invoice.amount_paid > 0
      ? invoice.amount_paid
      : null;
  if (!sessionId || !paymentIntentId || !amountCents) {
    return alertNotQueued(deps.queue, ids, 'missing_charge', sessionId, paymentIntentId);
  }

  const args = {
    p_subscription_id: ids.duplicateSubscriptionId,
    p_session_id: sessionId,
    p_payment_intent_id: paymentIntentId,
    p_amount_cents: amountCents,
    p_detail: { kept_subscription_id: ids.keptSubscriptionId, stripe_customer_id: ids.customerId },
  };
  let row: QueueRow | null = null;
  let lastError = 'no row returned';
  for (let attempt = 1; attempt <= QUEUE_WRITE_ATTEMPTS && !row; attempt += 1) {
    const result = await callQueue(deps.queue, args);
    if (result.row) row = result.row;
    else {
      lastError = result.error;
      console.error(
        `queue_duplicate_subscription_refund ${attempt}/${QUEUE_WRITE_ATTEMPTS} for ${ids.duplicateSubscriptionId} unconfirmed:`,
        lastError
      );
    }
  }

  if (!row) {
    const copy = queueUnconfirmedAlert({
      summaryHtml: `Customer <code>${ids.customerId}</code> holds two live premium subscriptions; <code>${ids.duplicateSubscriptionId}</code> is the duplicate. Do NOT cancel it yet: the retry only finds it while it is live.`,
      kind: KIND,
      sessionId,
      paymentIntentId,
      amountCents,
      reason: KIND,
      message: lastError,
    });
    await deps.queue.alertAdmin(copy.title, copy.html, {
      source: SOURCE,
      dedupeKey: `refund-queue-unconfirmed-${KIND}-${ids.duplicateSubscriptionId}`,
      skipEmailOnDuplicate: true,
    });
    throw new Error(
      `Duplicate subscription ${ids.duplicateSubscriptionId}: refund request could not be confirmed; Stripe will retry`
    );
  }

  if (row.outcome === 'other_request' || !row.refund_request_id) {
    return alertNotQueued(deps.queue, ids, 'other_request', sessionId, paymentIntentId);
  }
  await ensureRefundRequestAlert(deps.queue, {
    id: row.refund_request_id,
    status: row.request_status,
    kind: KIND,
    sessionId: row.stripe_checkout_session_id ?? sessionId,
    paymentIntentId: row.stripe_payment_intent_id ?? paymentIntentId,
    amountCents: row.amount_cents ?? amountCents,
    reason: KIND,
    summaryHtml: duplicateSubscriptionQueuedSummary(ids),
    title: 'Duplicate subscription: refund awaiting approval',
    skipEmailOnDuplicate: true,
    detail: {
      summary: duplicateSubscriptionCancelText(ids),
      duplicate_subscription_id: ids.duplicateSubscriptionId,
      kept_subscription_id: ids.keptSubscriptionId,
      stripe_customer_id: ids.customerId,
    },
  });
  return row.outcome as 'queued' | 'already_queued';
}

/**
 * Queue each duplicate among the customer's live subscriptions. Returns one
 * outcome per duplicate; empty when the customer holds at most one. Throws
 * when Stripe or the queue cannot be reached, so Stripe redelivers the event.
 */
export async function queueDuplicateSubscriptions(
  deps: DuplicateSubscriptionDeps,
  customerId: string,
  session: CompletedSubscriptionSession
): Promise<DuplicateSubscriptionOutcome[]> {
  const { kept, duplicates } = splitLiveSubscriptions(
    await listAllSubscriptions(deps.stripe, customerId)
  );
  if (!kept) return [];
  const outcomes: DuplicateSubscriptionOutcome[] = [];
  for (const duplicate of duplicates) {
    const ids = {
      customerId,
      duplicateSubscriptionId: duplicate.id,
      keptSubscriptionId: kept.id,
    };
    outcomes.push(await queueOne(deps, ids, session));
  }
  return outcomes;
}
