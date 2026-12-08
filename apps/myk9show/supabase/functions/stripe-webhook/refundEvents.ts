// refund.updated / refund.failed / charge.dispute.created handlers and the
// order refund ledger they share (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { extractPaymentIntentId } from '../_shared/entryFromCartItem.ts';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { refundIsClubFunded, refundKindFromMetadata } from '../_shared/orderSnapshot.ts';
import { alertDisputeCreated, createDisputeShowLookup } from './disputeAlert.ts';
import {
  routeRefundByCurrentState,
  type RefundLedgerContext,
} from '../_shared/refundSettlement.ts';
import { supabase, refundSettleDeps } from './webhookContext.ts';

/**
 * refund.updated and refund.failed. The branch (book, reverse, or nothing for
 * pending) is chosen from the refund routeRefundByCurrentState hands back:
 * for an approved queued refund that is Stripe's CURRENT copy, after its
 * attempt was settled from it, never the event payload (Codex rounds 4-5 on
 * #2689). Every other refund keeps its event copy: its ledger row's
 * failed/canceled state is terminal, so a stale success cannot resurrect it,
 * and Stripe redelivers a refund.failed until it is acknowledged.
 */
export async function handleRefundEvent(eventRefund: Stripe.Refund) {
  await routeRefundByCurrentState(refundSettleDeps, eventRefund, {
    book: bookSucceededRefund,
    terminal: handleTerminalRefund,
  });
}

async function bookSucceededRefund(refund: Stripe.Refund) {
  const paymentIntentId = extractPaymentIntentId(refund.payment_intent);
  if (!paymentIntentId) {
    console.error(`Succeeded refund ${refund.id} has no payment intent — cannot book ledger`);
    return;
  }
  const rows = await recordOrderRefundCents(paymentIntentId, {
    refundId: refund.id,
    amountCents: refund.amount,
    kind: refundKindFromMetadata(refund),
    clubFunded: refundIsClubFunded(refund),
  });
  if (rows?.length === 0) {
    await alertAdmin(
      'Succeeded refund arrived before its order — awaiting attachment',
      `<p>Refund <code>${refund.id}</code> for payment intent
       <code>${paymentIntentId}</code> succeeded before its
       <code>stripe_orders</code> row existed. The refund fact is retained and
       will attach automatically when the order is inserted.</p>
       <p>If the order never appears, investigate the checkout webhook for this
       payment intent; the retained refund currently contributes to no order.</p>`,
      {
        source: 'stripe-webhook',
        dedupeKey: `refund-awaiting-order-${refund.id}`,
      }
    );
  }
}

/**
 * A refund that was created (pending) and LATER failed leaves the ORDER ledger
 * holding an amount the customer never received: `charge.refunded` already booked
 * it, and it may have stamped `status = 'refunded'`. Reconciliation then keeps
 * subtracting a refund that never happened and the club's payout stays docked.
 *
 * So this flips that refund's LEDGER ROW to `state = 'failed'` and re-derives the
 * order totals and status, via `reverse_order_refund_cents`. A failed refund is a
 * STATE CHANGE, never a subtraction: nothing can be double-subtracted, no column
 * can be driven negative, and a redelivered `charge.refunded` for the same refund
 * cannot resurrect it (failed is TERMINAL).
 *
 * IDEMPOTENT by construction — the refund id is the ledger primary key, so a
 * duplicate terminal delivery leaves the same retained audit row and recomputed
 * totals. A terminal event arriving BEFORE a booking writes the authoritative
 * tombstone immediately; it does not depend on Stripe redelivery.
 *
 * The ENTRY-level refund columns are still the operator's job — the alert stays,
 * because the entry stamp and any re-issue are manual. An APPROVED queued refund
 * stamps no entries and its failure is already announced by the settle path
 * ("back in the approval queue"), so for it this alerts only when the reversal
 * itself did not land (Codex round 7 on #2689). Approved refunds with no order
 * by design (abandoned cart, payment link without a record) never reach here:
 * routeRefundByCurrentState stops them.
 *
 * NEVER THROWS for a bookkeeping failure: it must not disturb a committed
 * payment or make Stripe redeliver indefinitely. A failed reversal is reported
 * in the alert and the drift stays visible rather than silently "handled". The
 * one exception is an APPROVED queued refund whose attempt could not be settled
 * from Stripe (Stripe unreachable): routeRefundByCurrentState throws first,
 * before any bookkeeping, so Stripe redelivers (Codex round 4 on #2689).
 */
export async function handleTerminalRefund(
  refund: Stripe.Refund,
  terminalState: 'failed' | 'canceled',
  ctx: RefundLedgerContext
) {
  const entryId = refund.metadata?.entry_id ?? null;
  console.error(
    `CRITICAL: refund ${refund.id} (${refund.amount}¢) ${terminalState.toUpperCase()} after creation` +
      (entryId ? ` for entry ${entryId}` : '')
  );

  const paymentIntentId = extractPaymentIntentId(refund.payment_intent);
  let ledgerNote =
    '<p>The order ledger could NOT be corrected automatically: this refund carries no ' +
    'payment intent, so the reversal had nothing to key on. Clear the order refund ' +
    'columns by hand.</p>';
  // True once the order ledger is known to be right for this refund.
  let ledgerSettled = false;

  if (paymentIntentId) {
    try {
      const { data, error } = await supabase.rpc('reverse_order_refund_cents', {
        p_payment_intent_id: paymentIntentId,
        p_refund_id: refund.id,
        p_amount_cents: refund.amount,
        p_kind: refundKindFromMetadata(refund),
        p_terminal_state: terminalState,
      });
      if (error) throw error;
      const rows = (data ?? []) as Array<{ order_id: string; reversed: boolean }>;
      const changed = rows.filter(r => r.reversed).length;
      if (rows.length === 0) {
        ledgerNote = `<p>The order ledger was NOT corrected: no <code>stripe_orders</code> row
           matched payment intent <code>${paymentIntentId}</code>. Nothing was booked
           against an order, so nothing needed reversing — but verify by hand.</p>`;
      } else if (changed === 0) {
        ledgerSettled = true;
        ledgerNote = `<p>The order ledger was already corrected for this refund (idempotent
           redelivery) — no change made.</p>`;
      } else {
        ledgerSettled = true;
        ledgerNote = `<p>The order ledger HAS been corrected automatically: this refund's
           ${(refund.amount / 100).toFixed(2)} USD was reversed out of ${changed}
           <code>stripe_orders</code> row(s) and the refunded status re-derived, so
           reconciliation no longer subtracts money the customer never received.</p>`;
      }
    } catch (err) {
      console.error(`Could not reverse failed refund ${refund.id} on the order ledger:`, err);
      ledgerNote = `<p>The order ledger could NOT be corrected automatically
         (<code>${err instanceof Error ? err.message : String(err)}</code>). The order still
         records a refund the customer never received — clear its refund columns by hand.</p>`;
    }
  }

  if (ctx.approvedRequest) {
    if (ledgerSettled) {
      console.log(`Approved refund ${refund.id} ${terminalState}: order ledger reversed`);
      return;
    }
    await alertAdmin(
      `Approved refund ${terminalState.toUpperCase()} — order ledger needs a look`,
      `<p>Approved queued refund <code>${refund.id}</code> (request kind
       <code>${ctx.approvedRequest.kind}</code>) is <code>${terminalState}</code>; the
       customer was NOT paid and the request is back in the approval queue.</p>
       ${ledgerNote}`,
      { source: 'stripe-webhook', dedupeKey: `refund-terminal-${refund.id}` }
    );
    return;
  }

  await alertAdmin(
    `Stripe refund ${terminalState.toUpperCase()} — customer was not paid`,
    `<p>Refund <code>${refund.id}</code> for ${(refund.amount / 100).toFixed(2)} USD has
     status <code>${terminalState}</code>${entryId ? ` (entry <code>${entryId}</code>)` : ''} —
     the customer was NOT paid.</p>
     ${ledgerNote}
     <p>Recovery: the ENTRY-level refund columns are still stamped — clear them (see the
     runbook's "Manual reconciliation" section), then re-issue the refund from the entries
     page. The refund function ignores dead refunds, so re-issuing is safe.</p>`,
    { source: 'stripe-webhook', dedupeKey: `refund-terminal-${refund.id}` }
  );
}

/** Chargeback opened: alert and page the operator once (disputeAlert.ts, MYK9-1960). */
export async function handleDisputeCreated(dispute: Stripe.Dispute) {
  await alertDisputeCreated({ findShowId: createDisputeShowLookup(supabase), alertAdmin }, dispute);
}

/**
 * Reconciliation backstop for refunds issued OUTSIDE stripe-refund-entry
 * (e.g. the Stripe dashboard). A payment intent can cover a whole cart, so a
 * dashboard refund can't be attributed to a single entry — mark the order and
 * log loudly for manual entry-level reconciliation. Refunds from
 * app-originated refunds carry metadata and were already recorded.
 */
/**
 * Record a refund onto every order for a payment intent, ATOMICALLY, splitting
 * it between the two economically-opposite refund columns (see the attribution
 * invariant in _shared/orderSnapshot.ts):
 *   collected = amount_cents − make_whole_refunded_cents − refunded_cents
 *
 * This is the single writer of both refund columns for the whole refund story,
 * and it runs for EVERY refund source — per-entry app refunds, make-whole
 * refunds approved from the queue, bulk show-cancellation refunds, and dashboard refunds alike.
 * Before this, app-originated refunds returned early and never recorded a
 * refund at all, so reconciliation silently understated exactly the refunds the
 * app itself issued.
 *
 * LEDGER MODEL (MYK9-54 rework): each Stripe refund is ONE ROW in
 * `stripe_order_refunds`, keyed on the Stripe refund id, and the two order
 * columns are RECOMPUTED from those rows. Idempotency is a property of the
 * PRIMARY KEY rather than of an algorithm, so a duplicate or out-of-order
 * delivery is an upsert of the same row and the totals are unchanged. The
 * previous monotonic counters could not represent "this refund was un-done" and
 * a redelivered `charge.refunded` silently undid a `refund.failed` reversal.
 *
 * ATTRIBUTION: `kind` is recorded per refund at booking time — 'make_whole' from
 * the make-whole writers (which know their own refund's id), 'post_hoc' from the
 * `charge.refunded` sweep. The upsert never overwrites `kind`, so a make-whole
 * refund the approval writer already booked is never demoted to a post-hoc
 * platform loss by a later delivery, whatever the ordering.
 *
 * NEVER pass `charge.amount_refunded`: it is a CUMULATIVE total across both
 * refund kinds, and guessing the split from it is exactly what forced the
 * monotonic hack. Stripe carries the individual refunds on `charge.refunds.data`.
 *
 * STATUS (MYK9-54 review finding 1): the recompute also owns the
 * status/`refunded_at` transition — `status = 'refunded'` IFF the order is FULLY
 * refunded — so callers must NOT stamp it themselves. Because it is re-derived
 * rather than accumulated it now DEMOTES as well as promotes.
 *
 * Returns the affected order rows, or null when nothing was PERSISTED. Callers
 * must treat null as "the refund is not recorded" and leave the drift visible
 * (finding 5). Never throws: a committed payment must not be disturbed by a
 * bookkeeping failure.
 */
export interface RecordedRefundRow {
  order_id: string;
  order_type: string | null;
  order_status: string;
  order_amount_cents: number | null;
  make_whole_cents: number;
  post_hoc_cents: number;
  fully_refunded: boolean;
}

export async function recordOrderRefundCents(
  paymentIntentId: string,
  refund: {
    /** Stripe refund id — the ledger PRIMARY KEY. */
    refundId: string;
    amountCents: number;
    kind: 'make_whole' | 'post_hoc';
    /** Club-funded (MYK9-997): docked from the club's payout, not a platform loss. */
    clubFunded: boolean;
  }
): Promise<RecordedRefundRow[] | null> {
  const amountCents = Math.max(0, Math.round(refund.amountCents ?? 0));

  const { data, error } = await supabase.rpc('record_order_refund_cents', {
    p_payment_intent_id: paymentIntentId,
    p_refund_id: refund.refundId,
    p_amount_cents: amountCents,
    p_kind: refund.kind,
    p_club_funded: refund.clubFunded,
  });

  if (error) {
    console.error(`Could not record refund ${refund.refundId} for ${paymentIntentId}:`, error);
    await alertAdmin(
      'Refund not recorded on the order — reconciliation understated',
      `<p>Refund <code>${refund.refundId}</code> for payment intent
       <code>${paymentIntentId}</code> (${(amountCents / 100).toFixed(2)} USD,
       kind <code>${refund.kind}</code>) could not be written to
       <code>stripe_order_refunds</code>:</p>
       <pre>${error.message}</pre>
       <p>The order was deliberately NOT marked refunded, so reconciliation still
       reports it as collected and the drift stays visible. Until the refund
       columns are set by hand, this order overstates collections.</p>`,
      {
        source: 'stripe-webhook',
        dedupeKey: `refund-write-failed-${refund.refundId}`,
      }
    );
    return null;
  }

  const rows = (data ?? []) as RecordedRefundRow[];
  if (rows.length === 0) {
    // No order matched. Not a write failure, but nothing was persisted either,
    // so the caller must not claim the order is refunded — an EMPTY array says
    // "the write ran and matched nothing", which the caller reports differently
    // from the null write failure above.
    console.error(`Refund for ${paymentIntentId} matched no stripe_orders row`);
  }
  return rows;
}
