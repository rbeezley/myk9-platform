// Source-pins the immutable Stripe order snapshot wiring (financial-reconciliation,
// MYK9-54). index.ts reads Deno.env at module scope and cannot be imported under
// plain vitest, so — following the source-text-regression convention (#624) — we
// assert against the file text. Grep this file before touching the snapshot
// population at the three stripe_orders insert sites or the refund path.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readStripeWebhookSource } from '../../../src/test/utils/stripeWebhookSource';

const webhookSource = readStripeWebhookSource();
const processingFeeSource = readFileSync(resolve(__dirname, '../_shared/processingFee.ts'), 'utf8');
const migrationSource = readFileSync(
  resolve(
    __dirname,
    '../../../../../supabase/migrations/20260717122000_stripe_order_snapshots.sql'
  ),
  'utf8'
);

describe('stripe-webhook snapshot wiring (source-pinned)', () => {
  it('imports the pure snapshot helpers', () => {
    expect(webhookSource).toContain('buildOrderSnapshotFields');
    // MYK9-2541: the fee read is shared with the nightly backfill job.
    expect(webhookSource).toContain('lookupProcessingFee');
    // The payment-link snapshot is built from the ACCEPTED entries, never
    // back-derived from the gross session total (review finding 2): deriving it
    // from the total made `amount == subtotal + fee` true by construction, so a
    // make-whole refund guaranteed a false Mismatch and the tie-out was a
    // tautology on that path.
    expect(webhookSource).toContain('resolveAcceptedEntrySnapshot');
    expect(webhookSource).not.toContain('deriveEntryFeeFromTotalCents');
  });

  it('fetches the charge balance transaction to capture the processing fee', () => {
    expect(processingFeeSource).toContain("['latest_charge.balance_transaction']");
    expect(processingFeeSource).toContain('extractProcessingFeeCents');
  });

  it('spreads snapshot fields into EVERY stripe_orders insert', () => {
    // Was three sites; `handleOneTimePaymentCompleted` was deleted on main by the
    // Stripe money-path audit (#1381), leaving the cart and payment-link inserts.
    // Since Codex round 14 on #2689 the payment-link row is built by
    // paymentLinkOrder.ts and inserted inside queue_payment_link_refund; since
    // MYK9-964 the cart row is built in fulfillCartRun and inserted inside
    // complete_cart_fulfillment. So the webhook has NO direct insert and ONE
    // spread (the cart order). The counts are pinned so a NEW insert site
    // cannot be added without a snapshot.
    const inserts = webhookSource.match(/\.from\('stripe_orders'\)\s*\.insert\(/g) ?? [];
    const spreads = webhookSource.match(/\.\.\.buildOrderSnapshotFields\(/g) ?? [];
    expect(inserts.length).toBe(0);
    expect(spreads.length).toBe(1);
    expect(readFileSync(resolve(__dirname, 'paymentLinkOrder.ts'), 'utf8')).toContain(
      '...buildOrderSnapshotFields('
    );
  });

  it('books who funded each refund, and refunds an order-less charge in full (MYK9-997)', () => {
    // Both booking paths (refund.updated and the charge.refunded sweep) read
    // the club-funded mark off the Stripe refund, and the ledger write sends it.
    expect(webhookSource.match(/clubFunded: refundIsClubFunded\(refund\)/g)?.length).toBe(2);
    expect(webhookSource).toContain('p_club_funded: refund.clubFunded');
    // The three order-less refund requests (two abandoned-cart claims, the
    // payment link with no link row) are the full charge Stripe collected:
    // claimAbandonedCartRefund and noLinkRecordObligation refund it whole.
    expect(webhookSource).toContain('chargedCents: abandonedGate.amountTotalCents');
    // MYK9-964: the racing-abandonment claim lives in handleUnclaimableCart.
    expect(webhookSource).toContain('chargedCents: input.freshTotalCents');
    expect(webhookSource).toContain('owed: noLinkRecordObligation(freshAmountTotalCents)');
    expect(webhookSource).not.toContain('chargedEntryFeesRefundCents');
  });

  it('never rewrites the immutable charge facts in the refund path', () => {
    const start = webhookSource.indexOf('async function handleChargeRefunded');
    const end = webhookSource.indexOf('\nasync function', start + 1);
    const body = webhookSource.slice(start, end);
    // The refund path must not touch the immutable charge facts.
    expect(body).not.toContain('platform_fee_cents');
    expect(body).not.toContain('entry_subtotal_cents');
    expect(body).not.toContain('stripe_processing_fee_cents');
  });

  it('records the refunds for EVERY refund source, before any early return', () => {
    const start = webhookSource.indexOf('async function handleChargeRefunded');
    const end = webhookSource.indexOf('\nasync function', start + 1);
    const body = webhookSource.slice(start, end);
    const ledgerWrite = body.indexOf('recordOrderRefundCents(');
    const appRefundEarlyReturn = body.indexOf('if (allFromAppRefund) {');
    expect(ledgerWrite).toBeGreaterThan(-1);
    // App-originated refunds (per-entry, approved queue refund, show refund) return early;
    // the refunds must already be recorded by then or reconciliation understates.
    expect(ledgerWrite).toBeLessThan(appRefundEarlyReturn);
  });

  it('books ONE LEDGER ROW PER REFUND, never a guess from the cumulative total', () => {
    const start = webhookSource.indexOf('async function handleChargeRefunded');
    const end = webhookSource.indexOf('\nasync function', start + 1);
    const body = webhookSource.slice(start, end);
    // `charge.amount_refunded` is a CUMULATIVE total across both refund kinds;
    // deriving the split from it is what forced the monotonic counters. Stripe
    // carries the individual refunds on charge.refunds.data.
    expect(body).toMatch(/for \(const listed of refunds\)/);
    expect(body).toMatch(/refundId:\s*refund\.id/);
    expect(body).toMatch(/amountCents:\s*refund\.amount \?\? 0/);
    // The kind is READ OFF THE STRIPE OBJECT, never hardcoded: this sweep can
    // beat the make-whole writer, and the ledger upsert never overwrites `kind`,
    // so hardcoding 'post_hoc' booked make-whole money as a permanent platform
    // loss (Codex round-7 finding).
    expect(body).toMatch(/kind:\s*refundKindFromMetadata\(refund\)/);
    expect(body).not.toMatch(/kind:\s*'post_hoc'/);
    expect(body).not.toMatch(/chargeTotalCents/);
    expect(body).not.toMatch(/amountCents:\s*charge\.amount_refunded/);
  });

  it('expands the refund list when the payload lacks it, and NEVER throws on failure', () => {
    const start = webhookSource.indexOf('async function resolveChargeRefunds');
    const end = webhookSource.indexOf('\nasync function', start + 1);
    const body = webhookSource.slice(start, end);
    expect(body).toContain('stripe.refunds.list');
    // A bookkeeping failure must not disturb a committed payment: return null,
    // let the caller alert, and leave the ledger untouched.
    expect(body).toContain('return null');
    expect(body).not.toContain('throw');
    const handler = webhookSource.slice(
      webhookSource.indexOf('async function handleChargeRefunded'),
      webhookSource.indexOf(
        '\nasync function',
        webhookSource.indexOf('async function handleChargeRefunded') + 1
      )
    );
    expect(handler).toContain('resolvedRefunds === null');
    expect(handler).toContain('order ledger NOT updated');
  });

  it('uses the shared lifecycle router and books only succeeded refunds', () => {
    const start = webhookSource.indexOf('async function handleChargeRefunded');
    const end = webhookSource.indexOf('\nasync function', start + 1);
    const body = webhookSource.slice(start, end);
    expect(body).toContain('routeRefundByCurrentState(refundSettleDeps, listed, {');
    expect(body).toContain("if (action !== 'book') continue");
    expect(body).toContain('sawSucceededRefund = true');
  });

  it('alerts when refund.updated succeeds before its order exists', () => {
    const start = webhookSource.indexOf('async function bookSucceededRefund');
    const end = webhookSource.indexOf('\nasync function', start + 1);
    const body = webhookSource.slice(start, end);
    expect(body).toContain('const rows = await recordOrderRefundCents');
    expect(body).toContain('rows?.length === 0');
    expect(body).toContain('Succeeded refund arrived before its order');
  });

  it('never creates a refund itself: unhonorable charges are queued for approval or alerted (MYK9-876)', () => {
    // Booking an APPROVED refund as make-whole, and only once Stripe reports it
    // succeeded, moved to _shared/refundApproval.ts (behavioral vitest there).
    expect(webhookSource).not.toContain('refunds.create');
    // MYK9-964: the cart-overflow share is queued by cartFulfillment.ts, which
    // neither refunds nor books a refund.
    const cartFulfillment = readFileSync(resolve(__dirname, 'cartFulfillment.ts'), 'utf8');
    expect(cartFulfillment).toContain("'complete_cart_fulfillment'");
    expect(cartFulfillment).not.toContain('refunds.create');
    expect(cartFulfillment).not.toContain('record_order_refund_cents');
  });

  it('routes every refund lifecycle event through the current-state router (Codex rounds 1-5, #2689)', () => {
    // The behaviour lives in _shared/refundSettlement.ts routeRefundByCurrentState
    // (vitest in refundApproval.test.ts): it settles an approved queued refund
    // and picks book / reverse from Stripe's CURRENT copy. This pins that both
    // entry points use it and that no handler decides from a status itself.
    for (const handler of [
      'async function handleRefundEvent',
      'async function handleChargeRefunded',
    ]) {
      const start = webhookSource.indexOf(handler);
      expect(start).toBeGreaterThan(-1);
      const end = webhookSource.indexOf('\nasync function', start + 1);
      expect(webhookSource.slice(start, end)).toContain(
        'await routeRefundByCurrentState(refundSettleDeps,'
      );
    }
    expect(webhookSource).not.toContain('resolveRefundLedgerAction(');
    expect(webhookSource).not.toContain('settleApprovedRefund(');
  });

  it('writes each queued refund WITH its fulfillment latch; nothing replays (Codex round 13, #2689)', () => {
    const body = (name: string) => {
      const start = webhookSource.indexOf(`async function ${name}`);
      expect(start).toBeGreaterThan(-1);
      return webhookSource.slice(start, webhookSource.indexOf('\nasync function', start + 1));
    };
    // The entry (unit-tested in paidSessionEntry.test.ts) skips first-time
    // validation for a fulfilled session and only ensures its request alert.
    const entry = body('handleCheckoutCompleted');
    expect(entry).toContain('await routePaidSession<SessionRefundRequest>(');
    // Round 15: the refund requests are read at the entry, before any validation.
    expect(entry).toContain('findRequests: () => refundRequestsForSession(session.id),');
    expect(entry).toContain(
      'await ensureSessionRefundAlerts(refundQueueDeps, session.id, requests);'
    );
    expect(entry).toContain('orderExists: () => orderExistsForSession(session.id),');
    expect(entry).toContain('await ensurePaymentLinkRefundAlert(refundQueueDeps, session.id);');
    expect(entry).toContain('fulfillCart: () => handleEntryPaymentCompleted(session, paidAtIso),');
    // MYK9-964: both replay-first branches send a cart's never-stamped
    // confirmation (behaviour: cartConfirmationReplay.test.ts).
    expect(entry).toContain(
      "if (checkoutType === 'entry') await sendCartConfirmationOnce(session);"
    );
    expect(entry).toContain("if (type === 'entry') await sendCartConfirmationOnce(session);");
    expect(entry).toContain(
      'fulfillPaymentLink: () => handleEntryPaymentRequestCompleted(session),'
    );
    for (const gone of [
      'replayQueuedRefundFromOrder',
      'replayOwedRefund',
      'queuedRefundFromOrder',
      'REFUND_QUEUE_MARKER',
      'invalid_entry_refund',
      'queueRefundForApproval',
      'request_refund_approval',
      "kind: 'cart_overflow'",
    ]) {
      expect(webhookSource, gone).not.toContain(gone);
    }

    // The payment link closes its latch and writes its refund in ONE call, and
    // no other write closes the link.
    const link = body('handleEntryPaymentRequestCompleted');
    expect(link).toContain('await settlePaymentLinkObligation(refundQueueDeps, {');
    // Round 14: the order is passed into that same call; there is no separate
    // order insert on this path, and the processing fee is fetched before it.
    expect(link).toContain('order: buildPaymentLinkOrder({');
    expect(link).not.toContain(".from('stripe_orders').insert(");
    expect(link.indexOf('await fetchProcessingFeeCents(paymentIntentId)')).toBeLessThan(
      link.lastIndexOf('await settlePaymentLinkObligation(refundQueueDeps, {')
    );
    // A redelivery that finds the latch closed ensures its request's alert.
    expect(link).toContain(
      "if (link.status === 'paid') await ensurePaymentLinkRefundAlert(refundQueueDeps, session.id);"
    );
    expect(link).toContain(
      "closeLinkFrom: shouldCloseLink ? (link.status === 'expired' ? 'expired' : 'open') : null,"
    );
    expect(link).not.toContain(".from('entry_payment_links')\n      .update(");
    expect(link).not.toContain("update({ status: 'paid'");

    // MYK9-964: the cart closes its latch, records its order and queues its
    // overflow refund in ONE call too, after every line is recorded, with the
    // processing fee fetched before it. The by-hand overflow alert is gone.
    const cart = body('fulfillCartRun');
    expect(cart).toContain('await closeCartThenSendReceipt(');
    // Codex P2 on #2744: the confirmation is never gated on which call closed the latch.
    expect(cart).not.toContain('latchClosed');
    // Codex round 2 on #2744: the receipt is gated per SESSION, on
    // cart_fulfillments.receipt_sent_at, never on the entries' confirmation stamp.
    const receiptDeps = webhookSource.slice(
      webhookSource.indexOf('function cartReceiptDeps('),
      webhookSource.indexOf('\n}\n', webhookSource.indexOf('function cartReceiptDeps('))
    );
    expect(receiptDeps).toContain(".select('completed_at, receipt_sent_at')");
    expect(receiptDeps).toContain(".is('receipt_sent_at', null)");
    expect(receiptDeps).not.toContain('confirmation_email_sent_at');
    expect(cart).not.toContain(".from('stripe_orders').insert(");
    expect(cart.indexOf('await workCartLines(')).toBeLessThan(
      cart.indexOf('await closeCartThenSendReceipt(')
    );
    expect(cart.indexOf('await fetchProcessingFeeCents(paymentIntentId)')).toBeLessThan(
      cart.indexOf('await closeCartThenSendReceipt(')
    );
    expect(webhookSource).not.toContain('queueCartOverflowRefund');
    expect(webhookSource).not.toContain('cartOverflowManualRefundAlert');
  });

  it('FAILS CLOSED: does not stamp refunded when the amount did not persist', () => {
    const start = webhookSource.indexOf('async function handleChargeRefunded');
    const end = webhookSource.indexOf('\nasync function', start + 1);
    const body = webhookSource.slice(start, end);
    // The ledger write returns null when the amount did not persist; the handler
    // must bail out THERE rather than continuing. Otherwise the order reads
    // refunded with 0 refunded cents and the drift is invisible to attention
    // logic precisely because the status already says refunded (finding 5).
    const guard = body.indexOf('if (recordedRows === null) {');
    expect(guard).toBeGreaterThan(-1);
    expect(body).toContain('deliberately NOT marking the order refunded');

    // And there must be NO blanket status stamp in this handler: the status
    // transition happens atomically inside record_order_refund_cents, which
    // stamps 'refunded' IFF fully refunded. A blanket update here would mark a
    // PARTIALLY refunded order as fully refunded (finding 1).
    expect(body).not.toMatch(/\.update\(\{[^}]*status: 'refunded'/s);
  });

  it('uses the ATOMIC SQL compare-and-set, not a read-then-write JS max', () => {
    const start = webhookSource.indexOf('async function recordOrderRefundCents');
    const end = webhookSource.indexOf('\nasync function', start + 1);
    const body = webhookSource.slice(start, end);
    expect(body).toContain("supabase.rpc('record_order_refund_cents'");
    // A select-then-update here is the non-atomic pattern that let two
    // concurrent deliveries both read 0 (review finding 4).
    expect(body).not.toContain(".from('stripe_orders')");
    expect(body).not.toContain('resolveCumulativeRefundedCents');
  });

  it('books the cart order fee the platform KEEPS: fee(served lines) (owner rule 2026-10-04)', () => {
    // The unserved lines' fee share is refunded with them
    // (cartOverflowRefundAmountCents), so the order books fee(paidSubtotal);
    // the tie-out is proven in _shared/cartOverflowFullRefund.test.ts.
    const start = webhookSource.indexOf('async function fulfillCartRun');
    const cart = webhookSource.slice(start, webhookSource.indexOf('\nasync function', start + 1));
    expect(cart).toMatch(
      /const snapshotPlatformFeeCents = cartOverflowKeptFeeCents\(\{\s*paidSubtotalCents: paidEntrySubtotalCents,/
    );
    expect(cart).toContain('platformFeeCents: snapshotPlatformFeeCents,');
    expect(cart).not.toContain('[...paidLineIds, ...noServiceLineIds].reduce(');
  });

  it('keeps amount_cents GROSS at the cart insert (no pre-netted overflow refund)', () => {
    // Collection invariant: pre-netting the overflow refund out of amount_cents
    // AND recording it in refunded_cents double-subtracts it (review finding A).
    expect(webhookSource).toContain('amount_cents: freshTotalCents');
    // Word-boundary: metadata.paid_amount_cents legitimately carries the
    // paid-only figure; the amount_cents COLUMN must not.
    expect(webhookSource).not.toMatch(/\bamount_cents: paidOrderAmountCents/);
  });

  it('tolerates delayed balance-transaction data by alerting pending, not zeroing', () => {
    expect(webhookSource).toContain('warnMissingProcessingFee');
    expect(webhookSource).toContain('net income cannot be finalized');
  });

  it('says the nightly job retries the pending fee, and no longer asks for a manual backfill', () => {
    const start = webhookSource.indexOf('async function warnMissingProcessingFee');
    const end = webhookSource.indexOf('\nasync function', start + 1);
    const body = webhookSource.slice(start, end);
    expect(body).toContain(
      "'Stripe processing fee not recorded yet: the nightly job retries it for 30 days.'"
    );
    expect(body).not.toContain('MANUAL BACKFILL REQUIRED');
    expect(body).not.toContain('does NOT resolve on its own');
    // cron-stripe-fee-backfill resolves the alert by this key.
    expect(body).toContain('dedupeKey: `processing-fee-pending-${paymentIntentId ?? context}`');
  });
});

describe('stripe_order_snapshots migration (source-pinned)', () => {
  it('adds the six snapshot columns', () => {
    for (const col of [
      'entry_subtotal_cents',
      'platform_fee_cents',
      'platform_fee_rate',
      'stripe_processing_fee_cents',
      'refunded_cents',
      'make_whole_refunded_cents',
    ]) {
      expect(migrationSource).toContain(col);
    }
  });

  it('defaults BOTH refund columns to 0, NOT NULL, non-negative', () => {
    expect(migrationSource).toMatch(/\brefunded_cents integer NOT NULL DEFAULT 0/);
    expect(migrationSource).toMatch(/make_whole_refunded_cents integer NOT NULL DEFAULT 0/);
    expect(migrationSource).toMatch(/CHECK \(make_whole_refunded_cents >= 0\)/);
  });

  it('documents the refund-attribution invariant that separates the two columns', () => {
    expect(migrationSource).toContain(
      'collected = amount_cents − make_whole_refunded_cents − refunded_cents'
    );
    // The make-whole column must be documented as NOT a platform loss, or a
    // consumer will subtract it from net income again.
    expect(migrationSource).toMatch(/NOT a platform loss/);
    expect(migrationSource).toMatch(/POST-HOC refunds only/);
  });

  it('creates the per-refund LEDGER keyed on the Stripe refund id', () => {
    expect(migrationSource).toContain('CREATE TABLE IF NOT EXISTS public.stripe_order_refunds');
    expect(migrationSource).toMatch(/stripe_refund_id text PRIMARY KEY/);
    expect(migrationSource).toMatch(
      /kind text NOT NULL CHECK \(kind IN \('make_whole', 'post_hoc'\)\)/
    );
    expect(migrationSource).toMatch(/state text NOT NULL DEFAULT 'succeeded'/);
    expect(migrationSource).toContain("CHECK (state IN ('succeeded', 'failed', 'canceled'))");
    // The array columns the counters used as idempotency keys are gone; the
    // ledger primary key replaces both.
    expect(migrationSource).toContain('DROP COLUMN IF EXISTS make_whole_refund_ids');
    expect(migrationSource).toContain('DROP COLUMN IF EXISTS reversed_refund_ids');
  });

  it('locks the money ledger down: RLS FORCEd, service_role only, no client grants', () => {
    expect(migrationSource).toContain(
      'ALTER TABLE public.stripe_order_refunds ENABLE ROW LEVEL SECURITY'
    );
    expect(migrationSource).toContain(
      'ALTER TABLE public.stripe_order_refunds FORCE ROW LEVEL SECURITY'
    );
    expect(migrationSource).toContain(
      'REVOKE ALL ON public.stripe_order_refunds FROM anon, authenticated'
    );
    expect(migrationSource).toContain('GRANT ALL ON public.stripe_order_refunds TO service_role');
    expect(migrationSource).not.toMatch(
      /GRANT[^;]*ON public\.stripe_order_refunds[^;]*TO (anon|authenticated)/
    );
  });

  it('exposes the refund RPCs, service_role only, with a locked search_path', () => {
    expect(migrationSource).toContain('CREATE FUNCTION public.record_order_refund_cents');
    expect(migrationSource).toContain('CREATE FUNCTION public.recompute_order_refund_totals');
    expect(migrationSource).toContain('SECURITY DEFINER');
    expect(migrationSource).toContain("SET search_path = ''");
    expect(migrationSource).toMatch(/REVOKE ALL ON FUNCTION public\.record_order_refund_cents/);
    expect(migrationSource).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.record_order_refund_cents\(text, text, integer, text\)\s*\n?\s*TO service_role/
    );
    // No client role may execute a money write.
    expect(migrationSource).not.toMatch(
      /GRANT EXECUTE ON FUNCTION public\.record_order_refund_cents[^;]*TO (anon|authenticated)/
    );
  });

  it('DERIVES the two columns from the ledger instead of incrementing counters', () => {
    // Monotonic counters cannot represent "this refund was un-done", which is how
    // a redelivered charge.refunded silently undid a refund.failed reversal.
    expect(migrationSource).toMatch(
      /FILTER \(WHERE f\.kind = 'make_whole' AND f\.state = 'succeeded'\)/
    );
    expect(migrationSource).toMatch(
      /FILTER \(WHERE f\.kind = 'post_hoc' AND f\.state = 'succeeded'\)/
    );
    expect(migrationSource).toMatch(/UPDATE public\.stripe_orders AS o/);
    // The reversal is a STATE CHANGE, never a subtraction.
    expect(migrationSource).toContain("v_state text := CASE WHEN p_terminal_state = 'canceled'");
    expect(migrationSource).toContain('FAILED/CANCELED ARE TERMINAL');
  });

  it('is RE-RUNNABLE: drops BOTH the old and the new RPC signatures first', () => {
    for (const sig of [
      'DROP FUNCTION IF EXISTS public.record_order_refund_cents(text, integer, integer)',
      'DROP FUNCTION IF EXISTS public.record_order_refund_cents(text, integer, text, integer)',
      'DROP FUNCTION IF EXISTS public.record_order_refund_cents(text, text, integer, text)',
      'DROP FUNCTION IF EXISTS public.reverse_order_refund_cents(text, text, integer)',
      'DROP FUNCTION IF EXISTS public.reverse_order_refund_cents(text, text, integer, text, text)',
      'DROP FUNCTION IF EXISTS public.recompute_order_refund_totals(text)',
    ]) {
      expect(migrationSource).toContain(sig);
    }
  });

  it('declares explicit read-only client grants and service-role write access', () => {
    expect(migrationSource).toContain(
      'REVOKE INSERT, UPDATE, DELETE ON public.stripe_orders FROM authenticated, anon'
    );
    expect(migrationSource).toContain('GRANT SELECT ON public.stripe_orders TO authenticated');
    expect(migrationSource).toContain('GRANT ALL ON public.stripe_orders TO service_role');
    // Client code must never gain a write grant to the money table.
    expect(migrationSource).not.toMatch(
      /GRANT[^;]*\b(INSERT|UPDATE|DELETE)\b[^;]*TO authenticated/
    );
  });

  it('documents a reversible down path without rewriting historical facts', () => {
    expect(migrationSource).toContain('DROP COLUMN IF EXISTS stripe_processing_fee_cents');
    expect(migrationSource).toContain('DROP COLUMN IF EXISTS make_whole_refunded_cents');
    expect(migrationSource).toContain('DROP FUNCTION IF EXISTS public.record_order_refund_cents');
    expect(migrationSource.toLowerCase()).toContain('no historical backfill');
  });
});
