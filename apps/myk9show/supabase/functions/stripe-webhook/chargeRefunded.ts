// charge.refunded handler and its unstamped show-refund recheck
// (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { extractPaymentIntentId } from '../_shared/entryFromCartItem.ts';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { ADMIN_PAYOUTS_LINK_HTML, unmarkedRefundStepsHtml } from '../_shared/refundAlertCopy.ts';
import { refundIsClubFunded, refundKindFromMetadata } from '../_shared/orderSnapshot.ts';
import {
  allRefundsAppOriginated,
  buildUnmatchedRefundAlert,
  decideShowRefundStampAlert,
  findShowRefundId,
} from '../_shared/chargeRefundedDecision.ts';
import { listAllChargeRefunds } from '../_shared/refundLifecycle.ts';
import { routeRefundByCurrentState } from '../_shared/refundSettlement.ts';
import { stripe, supabase, refundSettleDeps } from './webhookContext.ts';
import {
  handleTerminalRefund,
  type RecordedRefundRow,
  recordOrderRefundCents,
} from './refundEvents.ts';

/**
 * Resolve the INDIVIDUAL refunds on a charge. `charge.refunds` may be absent or
 * paginated on the event payload, and `charge.amount_refunded` is only a
 * cumulative total — useless for a per-refund ledger. Fall back to a list call.
 *
 * NEVER THROWS (existing hard requirement): a bookkeeping failure must not
 * disturb a committed payment or make Stripe redeliver indefinitely. On failure
 * it returns null; the caller alerts and leaves the ledger untouched.
 */
async function resolveChargeRefunds(charge: Stripe.Charge): Promise<Stripe.Refund[] | null> {
  const embedded = charge.refunds?.data ?? [];
  const complete = charge.refunds != null && charge.refunds.has_more !== true;
  if (complete && (embedded.length > 0 || (charge.amount_refunded ?? 0) === 0)) {
    return embedded;
  }
  try {
    return await listAllChargeRefunds<Stripe.Refund>(charge.id, params =>
      stripe.refunds.list(params)
    );
  } catch (err) {
    console.error(`Could not expand refunds for charge ${charge.id}:`, err);
    return null;
  }
}

export async function handleChargeRefunded(charge: Stripe.Charge, eventId: string) {
  const intentIdForLedger = extractPaymentIntentId(charge.payment_intent);

  const resolvedRefunds = await resolveChargeRefunds(charge);
  if (resolvedRefunds === null) {
    // Ledger deliberately untouched — booking a guessed split from the
    // cumulative `amount_refunded` is the unsound shortcut this rework removed.
    await alertAdmin(
      'Refund list unavailable — order ledger NOT updated',
      `<p>Stripe shows ${((charge.amount_refunded ?? 0) / 100).toFixed(2)} USD refunded on charge
       <code>${charge.id}</code>, but the app could not get the list of refunds, so it has NOT
       recorded what this notice reports. The order's totals may be too high.</p>
       <p>Stripe will not send this notice again by itself. Send it again from the Stripe
       dashboard (Developers → Events → Resend), then check that the order shows the refund. If it
       does not, ask a developer.</p>`,
      { source: 'stripe-webhook', dedupeKey: `refund-list-failed-${charge.id}` }
    );
    return;
  }
  const refunds = resolvedRefunds;

  // Skip only when EVERY refund came from an app flow (.some would let an app
  // refund mask a later dashboard refund on the same charge — review finding
  // #3). Mixed charges fall through to the RECONCILE log below.
  const allFromAppRefund = allRefundsAppOriginated(refunds);

  // COLLECTION INVARIANT: record the refunds BEFORE any early return, for every
  // refund source. Whether a refund needs an operator alert (below) is a
  // separate question from whether the money came back (always true here).
  //
  // ATTRIBUTION: one ledger row PER STRIPE REFUND, keyed on its id. Booked as
  // 'post_hoc' here because this handler cannot tell the kinds apart; the
  // make-whole writers book their own refund id as 'make_whole' at creation
  // time and the upsert never overwrites `kind`, so an already-booked
  // make-whole refund keeps its kind no matter which delivery lands first.
  //
  // A refund Stripe already reports as failed/canceled is skipped: it never
  // moved money, and `refund.failed` owns the terminal state flip.
  let recordedRows: RecordedRefundRow[] | null = null;
  let sawSucceededRefund = false;
  if (intentIdForLedger) {
    // Empty until a refund books rows; an all-skipped charge is "ran, matched
    // nothing", not a write failure.
    recordedRows = [];
    for (const listed of refunds) {
      // Settles an approved queued refund's attempt (covering a missed
      // refund.updated) and picks the branch from Stripe's current copy of it,
      // never from the listed copy (Codex round 5 on #2689).
      const booked: { rows: RecordedRefundRow[] | null } = { rows: null };
      const action = await routeRefundByCurrentState(refundSettleDeps, listed, {
        book: async refund => {
          booked.rows = await recordOrderRefundCents(intentIdForLedger, {
            refundId: refund.id,
            amountCents: refund.amount ?? 0,
            // Read the kind off the Stripe object rather than assuming post_hoc.
            // An approved make-whole refund stamps MAKE_WHOLE_METADATA_KEY at
            // creation, so this sweep attributes it correctly even when it wins
            // the race against that writer. Assuming 'post_hoc' here booked
            // make-whole money as a permanent platform loss (Codex round-7 finding).
            kind: refundKindFromMetadata(refund),
            // MYK9-997: a show-cancellation or secretary refund is docked
            // from the club's payout, never a platform loss.
            clubFunded: refundIsClubFunded(refund),
          });
        },
        terminal: handleTerminalRefund,
      });
      if (action !== 'book') continue;
      sawSucceededRefund = true;
      if (booked.rows === null) {
        recordedRows = null;
        break;
      }
      recordedRows = booked.rows;
    }
  }

  if (allFromAppRefund) {
    const showRefundId = findShowRefundId(refunds);
    if (showRefundId) {
      // Bulk show-cancellation refund: don't blanket-skip (that risks an
      // unstamped intent silently overpaying the club) or blanket-alert
      // (that floods admin once per entry on a 200-entry cancellation).
      // Check whether stamp_show_refund_entries actually ran.
      await alertIfShowRefundEntriesUnstamped(charge, showRefundId);
    } else {
      console.log(
        `charge.refunded for ${charge.id} originated from app refund flow — already recorded`
      );
    }
    return;
  }

  const paymentIntentId = extractPaymentIntentId(charge.payment_intent);
  if (!paymentIntentId) {
    console.error(`charge.refunded for ${charge.id} has no payment intent — cannot reconcile`);
    return;
  }

  if (!sawSucceededRefund) {
    console.log(
      `charge.refunded for ${paymentIntentId} contained no succeeded refunds — ledger unchanged`
    );
    return;
  }

  // FAIL CLOSED (MYK9-54 review finding 5): only stamp 'refunded' when the
  // amount actually PERSISTED. Stamping it after a failed ledger write leaves an
  // order that reads refunded with 0 refunded cents — invisible to attention
  // logic precisely because the status already says refunded. Leaving the status
  // alone preserves the drift so reconciliation can still see it. The write
  // failure was already alerted inside recordOrderRefundCents; return quietly
  // rather than throwing, so a committed payment is never disturbed.
  if (recordedRows === null) {
    console.error(
      `charge.refunded for ${paymentIntentId}: refund amount not persisted — ` +
        `deliberately NOT marking the order refunded so the drift stays visible`
    );
    return;
  }

  // Idempotent: re-delivery (or a second partial refund) re-applies the same state.
  // Snapshot contract (MYK9-54): the refund path never rewrites the original
  // charge facts (entry subtotal, platform fee, rate, processing fee). The
  // refund columns AND the status transition were both written above by
  // recordOrderRefundCents (atomic, all refund sources) — a separate blanket
  // `status = 'refunded'` here would have stamped a PARTIALLY refunded order as
  // fully refunded, so the rows it returned are used for reporting only.
  const data = recordedRows.map(row => ({ id: row.order_id, order_type: row.order_type }));
  if (data.length === 0) {
    console.error(`charge.refunded for ${paymentIntentId} matched no order — alerting`);
    const alert = buildUnmatchedRefundAlert({
      paymentIntentId,
      chargeId: charge.id,
      refundedAmountCents: charge.amount_refunded,
      eventId,
    });
    await alertAdmin(alert.title, alert.html, {
      source: 'stripe-webhook',
      severity: alert.severity,
      dedupeKey: alert.dedupeKey,
      detail: alert.detail,
    });
    return;
  }
  console.error(
    `RECONCILE: dashboard refund detected for ${paymentIntentId} (order ${data[0].id}, type ${data[0].order_type}). ` +
      `Entry-level refund columns were NOT updated — reconcile manually or re-issue via the app's refund dialog.`
  );
  // Payout math reads entries.refund_amount, which a dashboard refund never
  // touches — without action the club would be paid the refunded fee too
  // (Codex round-4 P2). The end-date+3-day payout delay is the window to act.
  await alertAdmin(
    'Dashboard refund needs reconciling before payout',
    `<p>A refund was made from the Stripe dashboard, not from the app (payment
     <code>${paymentIntentId}</code>, order <code>${data[0].id}</code>).</p>
     <p><strong>The club's payout will NOT take this refund off</strong>, because the entries
     were not marked refunded. <strong>Do not refund it again</strong>, or the exhibitor may be
     paid twice. Before the show's payout is sent (its end date plus 3 days), ask a developer to
     mark the affected entries refunded. Check the ${ADMIN_PAYOUTS_LINK_HTML} for the payout.</p>
     <p>For the developer: set <code>refund_amount</code> on those entries. See the runbook's
     "Never refund from the Stripe dashboard" section.</p>`,
    { source: 'stripe-webhook', dedupeKey: `dashboard-refund-reconcile-${paymentIntentId}` }
  );
}

// Give stripe-refund-show's synchronous stamp_show_refund_entries RPC a
// chance to finish before treating an unstamped intent as a real failure.
// It runs immediately after the Stripe refund it just created, so it
// normally beats Stripe's own webhook-delivery round trip — but that's not
// guaranteed, and a single unlucky ordering would turn a healthy show
// refund into a false CRITICAL alert (Codex review).
const SHOW_REFUND_STAMP_RECHECK_DELAY_MS = 2000;

/** Counts this intent's entries that showRefundPlan.ts's classify() would
 * consider stamp-eligible (online, charged, positive fee) and still lack a
 * refund_amount stamp. Eligibility mirrors classify() exactly so a sibling
 * entry the refund plan intentionally skips — zero-fee, offline-paid, never
 * charged — never gets counted as a missed stamp. The "still needs a stamp"
 * signal itself checks refund_amount directly, not payment_status: the
 * alert's own recovery text tells an operator to "stamp the entries
 * manually," and a manual refund_amount fix that leaves payment_status at
 * 'paid' must clear the alert on redelivery, not keep re-firing on it
 * (Codex review). payment_status is only used to admit both the pre-stamp
 * ('paid') and post-stamp ('refunded') states as "was actually charged". */
async function countUnstampedShowRefundEntries(paymentIntentId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('entries')
    .select('id')
    .eq('stripe_payment_intent_id', paymentIntentId)
    .eq('payment_method', 'online')
    .in('payment_status', ['paid', 'refunded'])
    .gt('entry_fee', 0)
    .is('refund_amount', null);

  if (error) {
    console.error(`Error checking show-refund stamp state for intent ${paymentIntentId}:`, error);
    return null;
  }
  return data?.length ?? 0;
}

/** Confirms stamp_show_refund_entries actually ran for this bulk
 * show-cancellation refund's intent. Unstamped entries mean the payout cron
 * will not deduct their fee — the club would be paid the refunded fee too.
 * Arriving via webhook (rather than only the synchronous stripe-refund-show
 * response) makes this the post-mortem detector for a mid-bulk process kill. */
async function alertIfShowRefundEntriesUnstamped(charge: Stripe.Charge, showId: string) {
  const paymentIntentId = extractPaymentIntentId(charge.payment_intent);
  if (!paymentIntentId) {
    console.error(
      `charge.refunded for show ${showId} charge ${charge.id} has no payment intent — cannot verify stamp state`
    );
    return;
  }

  let unstampedCount = await countUnstampedShowRefundEntries(paymentIntentId);
  if (unstampedCount === null) return;

  if (unstampedCount > 0) {
    await new Promise(resolve => setTimeout(resolve, SHOW_REFUND_STAMP_RECHECK_DELAY_MS));
    unstampedCount = await countUnstampedShowRefundEntries(paymentIntentId);
    if (unstampedCount === null) return;
  }

  const decision = decideShowRefundStampAlert(unstampedCount);
  if (decision.action === 'none') {
    console.log(
      `charge.refunded for show ${showId} (intent ${paymentIntentId}) — entries already stamped`
    );
    return;
  }

  const { unstampedEntryCount } = decision;
  console.error(
    `CRITICAL: show refund for ${showId} (intent ${paymentIntentId}) has ${unstampedEntryCount} unstamped entr${unstampedEntryCount === 1 ? 'y' : 'ies'} — payout will overpay unless corrected.`
  );
  await alertAdmin(
    'Show refund entries not stamped — payout may overpay',
    `<p>A refund was created in Stripe for show <code>${showId}</code> (payment
     <code>${paymentIntentId}</code>), but ${unstampedEntryCount} entr${unstampedEntryCount === 1 ? 'y is' : 'ies are'}
     not marked refunded in the app.</p>
     <p>Until ${unstampedEntryCount === 1 ? 'it is' : 'they are'} marked, the club's payout will NOT take
     ${unstampedEntryCount === 1 ? 'that fee' : 'those fees'} off, so act before the payout is sent.
     ${unmarkedRefundStepsHtml('run the show refund again (it reuses the refund Stripe already has, so nobody is paid twice), or ask a developer to mark the entries refunded.')}
     Check the ${ADMIN_PAYOUTS_LINK_HTML}.</p>`,
    { source: 'stripe-webhook', dedupeKey: `show-refund-unstamped-${paymentIntentId}` }
  );
}
