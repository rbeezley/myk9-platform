// entry_payment_request (payment link) checkout completion
// (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { extractPaymentIntentId } from '../_shared/entryFromCartItem.ts';
import {
  INACTIVE_ENTRY_STATUSES,
  reconcileEntryPaymentRequest,
} from '../_shared/entryPaymentReconcile.ts';
import { reconcileEntryPaymentUpdateOutcome } from '../_shared/entryPaymentUpdateReconcile.ts';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { recordChargedFeesForStamped } from '../_shared/entryFeeRecord.ts';
import { decodeStampedPlatformFeeRates } from '../_shared/platformFee.ts';
import { resolveAcceptedEntrySnapshot } from '../_shared/orderSnapshot.ts';
import { decideFreshSessionGate } from '../_shared/freshSessionGate.ts';
import { buildPaymentLinkOrder } from './paymentLinkOrder.ts';
import { paymentLinkRowOrMissing, throwIfDbError } from './transientDbError.ts';
import {
  ensurePaymentLinkRefundAlert,
  noLinkRecordObligation,
  RESOLVE_INSTEAD_HTML,
  settlePaymentLinkObligation,
} from '../_shared/refundRequests.ts';
import { paymentLinkNeedsManualAmountAlert } from '../_shared/refundAlertCopy.ts';
import { sendPaymentLinkReceipt } from './paymentLinkReceipt.ts';
import {
  stripe,
  supabase,
  refundQueueDeps,
  fetchProcessingFeeCents,
  warnMissingProcessingFee,
} from './webhookContext.ts';
import { paymentLinkReceiptGate, readLinkCustomerRowId } from './cartReceipts.ts';
import { loadPaymentReconciliationEntries } from './payFinishPaymentLine.ts';
import { addMoneyRootFees, stampWithinFormDue } from './formDuePatches.ts';
import {
  stampWithdrawalSnapshot,
  paidExpiredClaimHasReplacementOffer,
  loadEntryPaymentLineItemFees,
  rereadNoOpPatchEntries,
} from './paidEntryHelpers.ts';

/**
 * Handle a secretary-initiated entry payment-link completion
 * (metadata.type='entry_payment_request' from the stripe-payment-link fn).
 *
 * Unlike the cart flow, the entries ALREADY EXIST — a mail-in entry sitting at
 * payment_status='pending', or a promoted waitlist entry at 'pending-payment'.
 * We MARK them paid (not create them); see _shared/entryPaymentReconcile.ts.
 * The persisted entry_payment_links row is both the anti-tamper anchor (a paid
 * session must have one) and the idempotency latch (once it leaves 'open', a
 * re-delivered event is a no-op).
 */
export async function handleEntryPaymentRequestCompleted(session: Stripe.Checkout.Session) {
  // MP-07: the webhook payload's payment_status/amount_total are untrusted
  // (same reasoning as the cart path's fresh retrieve above) — a payment
  // link's payload could carry a stale/tampered amount_total, and delayed
  // payment methods can deliver checkout.session.completed before money
  // actually lands. Retrieve fresh and use ONLY the fresh values for every
  // downstream write; never the payload's.
  const freshSession = await stripe.checkout.sessions.retrieve(session.id);
  const freshGate = decideFreshSessionGate(freshSession);
  if (freshGate.action === 'skip') {
    console.log(
      `Payment link session ${session.id}: ${freshGate.reason} — waiting for a paid event`
    );
    return;
  }
  const freshAmountTotalCents = freshGate.amountTotalCents;

  const paymentIntentId = extractPaymentIntentId(session.payment_intent);

  // MYK9-2338: a failed read throws (5xx, Stripe retries); only a confirmed
  // missing row reaches the refund request below.
  const link = paymentLinkRowOrMissing(
    await supabase
      .from('entry_payment_links')
      .select('id, show_id, entry_ids, status')
      .eq('stripe_checkout_session_id', session.id)
      .maybeSingle(),
    session.id
  );

  if (!link) {
    // A PAID session with no link row: tampering, or the row was lost. Charge
    // taken, nothing marked paid, no Stripe retry — alert (Task 3.5 refund).
    console.error(`Paid payment-link session ${session.id} has no link row`);
    await alertAdmin(
      'Paid payment link has no record — entries NOT marked paid',
      `<p>Checkout session <code>${session.id}</code> (entry_payment_request) was PAID,
       but no <code>entry_payment_links</code> row matches it. No entries were marked
       paid and Stripe will not retry.</p>
       <p>The full charge, service fee included, is queued for refund approval
       (MYK9-997: the exhibitor got nothing). ${RESOLVE_INSTEAD_HTML}</p>`,
      { source: 'stripe-webhook', dedupeKey: `payment-link-no-record-${session.id}` }
    );
    // No link row, so no latch: the refund request is the only write, and a
    // redelivery takes this same path to the same idempotent call.
    await settlePaymentLinkObligation(refundQueueDeps, {
      sessionId: session.id,
      paymentIntentId,
      linkId: null,
      closeLinkFrom: null,
      // Nothing was served: the full charge, service fee included (MYK9-997).
      owed: noLinkRecordObligation(freshAmountTotalCents),
      showId: null,
      paidEntryIds: [],
    });
    return;
  }

  const entryIds = (link.entry_ids as string[] | null) ?? [];
  const loadedEntries = await loadPaymentReconciliationEntries(entryIds);
  // MYK9-2338: nothing is written yet, so a failed read throws and Stripe retries.
  throwIfDbError(
    loadedEntries.error,
    `Could not read the entries of payment link ${link.id} for ${session.id}`
  );

  const {
    entries,
    reconciliationEntryIds,
    duplicateEntryIds,
    lifecycleEntryIdsByRoot,
    blockedEntryIds,
  } = loadedEntries;
  // MYK9-2681: a waitlist claim's customer, read while nothing is written (a failed read
  // throws and Stripe retries). Its order then joins the claimant's entry form.
  const linkCustomerId = await readLinkCustomerRowId(freshSession);

  const result = reconcileEntryPaymentRequest({
    linkStatus: link.status,
    sessionPaymentStatus: freshSession.payment_status ?? null,
    expectedEntryIds: entryIds,
    entries,
    reconciliationEntryIds,
    duplicateEntryIds,
    lifecycleEntryIdsByRoot,
    blockedEntryIds,
    paymentIntentId,
  });

  if (result.action === 'skip') {
    console.log(
      `Payment link ${session.id} skipped (${result.skipReason}; link status: ${link.status}, payment_status: ${freshSession.payment_status})`
    );
    // A closed latch has its refund request beside it (written in the same
    // transaction): a redelivery after a lost response ensures its alert.
    if (link.status === 'paid') await ensurePaymentLinkRefundAlert(refundQueueDeps, session.id);
    if (link.status === 'paid')
      await sendPaymentLinkReceipt(paymentLinkReceiptGate(session), session.id);
    return;
  }

  // Entries the link was created for that no longer exist/in-show, or that were
  // already paid by another link. The valid subset is still marked paid; the
  // invalid subset is refunded below after the stripe_orders row is recorded.
  if (result.missingEntryIds.length > 0) {
    console.error(`Payment link ${session.id} references missing entries:`, result.missingEntryIds);
    await alertAdmin(
      'Payment link paid for entries that no longer exist',
      `<p>Session <code>${session.id}</code> was PAID, but these entries it was created for
       are gone (deleted/withdrawn since): <code>${result.missingEntryIds.join(', ')}</code>
       (payment intent <code>${paymentIntentId ?? 'unknown'}</code>).</p>
       <p>The invalid portion is queued for refund approval after recording payment history.
       ${RESOLVE_INSTEAD_HTML}</p>`,
      { source: 'stripe-webhook', dedupeKey: `payment-link-missing-entries-${session.id}` }
    );
  }
  if (result.inactiveEntryIds.length > 0) {
    console.error(
      `Payment link ${session.id} references inactive entries:`,
      result.inactiveEntryIds
    );
    await alertAdmin(
      'Payment link paid for inactive entries',
      `<p>Session <code>${session.id}</code> was PAID, but these entries are no longer
       active in the show: <code>${result.inactiveEntryIds.join(', ')}</code>
       (payment intent <code>${paymentIntentId ?? 'unknown'}</code>).</p>
       <p>The invalid portion is queued for refund approval after recording payment history.
       ${RESOLVE_INSTEAD_HTML}</p>`,
      { source: 'stripe-webhook', dedupeKey: `payment-link-inactive-entries-${session.id}` }
    );
  }

  // Loaded UNCONDITIONALLY (MYK9-54 review finding 2): these authoritative
  // per-entry line-item fees are what the financial snapshot below is built
  // from, not just the refund amount. Deriving the snapshot from the session
  // total instead overstated the platform fee on every partial-invalid order.
  const entryFeesById = await loadEntryPaymentLineItemFees(session.id);
  addMoneyRootFees(entryFeesById, entryIds, reconciliationEntryIds);
  // Apply per-entry patches. The payment + active-status guards make each
  // update a no-op if something already paid/removed it after the pre-read.
  // Marks payment_method='online' so cron-process-payouts actually pays the
  // club for these entries (Task 1 / Task 3 Step 4).
  const updatedEntryIds: string[] = [];
  const inactiveEntryStatusFilter = `(${[...INACTIVE_ENTRY_STATUSES].join(',')})`;
  // MYK9-3758: only the classes their entry form still owes for are stamped.
  const { patches, overDueEntryIds } = await stampWithinFormDue(
    supabase,
    {
      showId: link.show_id as string,
      patches: result.patches,
      chargedCentsById: entryFeesById,
    },
    async split => {
      for (const patch of split.patches) {
        if (patch.allowExpiredPromotionClaim) {
          const collided = await paidExpiredClaimHasReplacementOffer(patch.id, session.id);
          if (collided) continue;
        }

        const update: Record<string, unknown> = {
          payment_status: patch.payment_status,
          payment_method: patch.payment_method,
          stripe_payment_intent_id: patch.stripe_payment_intent_id,
        };
        if (
          patch.entry_status &&
          (!patch.entryStatusEntryId || patch.entryStatusEntryId === patch.id)
        ) {
          update.entry_status = patch.entry_status;
        }
        let updateQuery = supabase
          .from('entries')
          .update(update)
          .eq('id', patch.id)
          .eq('payment_status', 'pending')
          // MYK9-3114: an entry deleted after the pre-read (its show deleted while
          // this link was open) is never stamped paid; the no-op re-read below
          // treats it as invalid and its share of the charge is refunded.
          .is('deleted_at', null);
        updateQuery = patch.allowExpiredPromotionClaim
          ? updateQuery.eq('entry_status', 'promotion-expired')
          : updateQuery.not('entry_status', 'in', inactiveEntryStatusFilter);

        const { data: updatedRows, error } = await updateQuery.select('id');
        if (error) {
          console.error(`Failed to mark entry ${patch.id} paid:`, error);
          await alertAdmin(
            'Payment link paid but an entry could not be stamped',
            `<p>Session <code>${session.id}</code> was PAID but stamping entry
         <code>${patch.id}</code> failed:</p><pre>${error.message}</pre>
         <p>Until it is stamped paid+online, cron-process-payouts will NOT pay the
         club for it. Recovery: stamp the entry manually.</p>`,
            { source: 'stripe-webhook', dedupeKey: `payment-link-stamp-failed-${patch.id}` }
          );
        }
        updatedEntryIds.push(...((updatedRows ?? []) as { id: string }[]).map(row => row.id));

        if (
          updatedRows?.length &&
          patch.entry_status &&
          patch.entryStatusEntryId &&
          patch.entryStatusEntryId !== patch.id
        ) {
          const { error: lifecycleError } = await supabase
            .from('entries')
            .update({ entry_status: patch.entry_status })
            .eq('id', patch.entryStatusEntryId)
            .eq('entry_status', 'pending-payment')
            .is('deleted_at', null)
            .not('entry_status', 'in', inactiveEntryStatusFilter);
          if (lifecycleError) {
            console.error(
              `Failed to advance move-up destination ${patch.entryStatusEntryId}:`,
              lifecycleError
            );
          }
        }
      }
      return split;
    }
  );
  const plannedPatchIds = patches.map(p => p.id);

  // Freeze the withdrawal policy these entries were paid under (best-effort).
  const withdrawalSnapshotEntryIds = [
    ...updatedEntryIds,
    ...patches.map(patch => patch.entryStatusEntryId).filter((id): id is string => Boolean(id)),
  ];
  await stampWithdrawalSnapshot(
    [...new Set(withdrawalSnapshotEntryIds)],
    link.show_id as string | null
  );

  const noOpPatchIds = plannedPatchIds.filter(id => !updatedEntryIds.includes(id));
  const rereadNoOpEntries = await rereadNoOpPatchEntries(noOpPatchIds, session.id);

  // The ONE entry_fee write rule (_shared/entryFeeRecord), run ONCE per stamped
  // entry after the root mapping above: a stamped entry whose stored fee is NULL or
  // 0 records the amount actually charged, so stripe-refund-entry can compute its
  // refundable amount; a positive fee (known from the entries already loaded) costs
  // no request and is never overwritten.
  {
    const storedFeeById = new Map(entries.map(entry => [entry.id, entry.entry_fee]));
    const feeRecords = await recordChargedFeesForStamped(supabase, {
      stampedEntryIds: updatedEntryIds,
      storedFeeById,
      chargedCentsById: entryFeesById,
    });
    for (const { id: stampedId, error } of feeRecords.failed) {
      const chargedCents = entryFeesById.get(stampedId) ?? 0;
      console.error(`Could not record the charged fee on entry ${stampedId}:`, error);
      await alertAdmin(
        'Paid entry fee could not be recorded',
        `<p>Entry <code>${stampedId}</code> was paid ${(chargedCents / 100).toFixed(2)} USD
         (session <code>${session.id}</code>) but its entry_fee could not be recorded:</p>
         <pre>${error.message}</pre>
         <p>Recovery: set entry_fee to ${(chargedCents / 100).toFixed(2)} on that entry.</p>`,
        { source: 'stripe-webhook', dedupeKey: `entry-fee-record-failed-${stampedId}` }
      );
    }
  }
  // Declared here rather than beside the snapshot below because the make-whole
  // refund needs them too: the flat per-checkout component and the floor are
  // earned once per CHARGE, so splitting them across the invalid entries
  // refunded fee income the platform had genuinely retained (MYK9-197 B1).
  // Absent stamps read as 0 — see decodeStampedPlatformFeeRates.
  const linkFeeRates = decodeStampedPlatformFeeRates(
    freshSession.metadata,
    Deno.env.get('PLATFORM_FEE_PERCENT')
  );
  const updateOutcome = reconcileEntryPaymentUpdateOutcome({
    plannedPatchIds,
    updatedEntryIds,
    rereadNoOpEntries,
    initialMissingEntryIds: result.missingEntryIds,
    initialInactiveEntryIds: result.inactiveEntryIds,
    initialUnresolvedEntryIds: result.unresolvedEntryIds,
    initialAlreadyPaidEntryIds: result.alreadyPaidEntryIds,
    overDueEntryIds,
    initialSameIntentPaidEntryIds: result.sameIntentPaidEntryIds,
    paymentIntentId,
    sessionAmountTotalCents: freshAmountTotalCents,
    entryFeesById,
    platformFeeRates: linkFeeRates,
  });

  const paidIds = updateOutcome.paidEntryIds;

  // Immutable financial snapshot (MYK9-54 review finding 2). Built from the
  // ACCEPTED entries and their authoritative Checkout line-item fees — the same
  // way the cart path uses paidEntrySubtotalCents — NOT by back-deriving the
  // split from the session total. The session total includes lines that were
  // never accepted (missing/inactive/already-paid entries, queued for refund below),
  // so deriving from it overstated platform_fee_cents on every partial-invalid
  // order AND forced `amount == subtotal + fee` to hold by construction, which
  // made the tie-out `amount == subtotal + fee + make_whole` fail by exactly the
  // refund. Capture Stripe's actual processing fee (NULL = pending, never zero).
  const linkFeeSplit = resolveAcceptedEntrySnapshot(
    paidIds,
    entryFeesById,
    linkFeeRates,
    updateOutcome.invalidEntryIds
  );
  if (linkFeeSplit.status === 'unverifiable') {
    // Columns stay NULL (rate-unverifiable), never a guessed number that would
    // silently enter platform income reporting.
    await alertAdmin(
      'Payment-link order recorded without a fee snapshot',
      `<p>Session <code>${session.id}</code> was PAID, but Stripe reported no
       line-item fee for accepted entries
       <code>${linkFeeSplit.missingFeeEntryIds.join(', ')}</code>.</p>
       <p><code>entry_subtotal_cents</code> / <code>platform_fee_cents</code> were
       left NULL rather than estimated, so this order reports as
       rate-unverifiable in reconciliation until the values are set by hand.</p>`,
      { source: 'stripe-webhook', dedupeKey: `payment-link-fee-unverifiable-${session.id}` }
    );
  }
  // Fetched BEFORE the latch: the order is written in the same transaction.
  const linkProcessingFeeCents = await fetchProcessingFeeCents(paymentIntentId);

  // Close the link (idempotency latch) after reconciliation, record the order
  // (payment history), resolve the paid entries' waitlist offers (MYK9-968)
  // AND write what the invalid entries are owed, in ONE transaction
  // (queue_payment_link_refund; Codex rounds 13-14 on #2689). A lost response
  // therefore leaves nothing for the replay-first redelivery to repair. A
  // closed latch always has its order and its request; an existing
  // order is left as it is (ON CONFLICT DO NOTHING). Same-intent paid rows make
  // concurrent Stripe deliveries idempotent without closing the retry path
  // before entries are stamped. Expired promotion claims revive only when at
  // least one entry was actually stamped paid. Throws (5xx) when it cannot be
  // confirmed; the latch is then still open and the redelivery runs this again.
  const shouldCloseLink =
    link.status === 'open' || (link.status === 'expired' && paidIds.length > 0);
  const invalidEntryIds = updateOutcome.invalidEntryIds;
  const decision = updateOutcome.refundDecision;
  const owesRefund = invalidEntryIds.length > 0 && decision.action === 'refund';
  const invalidList = invalidEntryIds.length
    ? ` Invalid entries: <code>${invalidEntryIds.join(', ')}</code>.`
    : '';
  await settlePaymentLinkObligation(refundQueueDeps, {
    sessionId: session.id,
    paymentIntentId,
    linkId: link.id,
    closeLinkFrom: shouldCloseLink ? (link.status === 'expired' ? 'expired' : 'open') : null,
    owed: owesRefund
      ? {
          amountCents: decision.amountCents,
          reason: decision.reason,
          detail: { invalid_entry_ids: invalidEntryIds, over_form_due_entry_ids: overDueEntryIds },
          summaryHtml: `A payment-link charge could not be honored in full.${invalidList}`,
        }
      : null,
    showId: (link.show_id as string | null) ?? null,
    order: buildPaymentLinkOrder({
      sessionId: session.id,
      paymentIntentId,
      amountTotalCents: freshAmountTotalCents,
      currency: session.currency ?? null,
      linkId: link.id,
      customerId: linkCustomerId,
      showId: (link.show_id as string | null) ?? null,
      paidEntryIds: paidIds,
      entrySubtotalCents: linkFeeSplit.entrySubtotalCents,
      platformFeeCents: linkFeeSplit.platformFeeCents,
      platformFeeRate: linkFeeRates.percent,
      stripeProcessingFeeCents: linkProcessingFeeCents,
      paidAt: new Date().toISOString(),
    }),
    paidEntryIds: paidIds,
  });
  if (linkProcessingFeeCents === null) {
    await warnMissingProcessingFee(paymentIntentId, `payment link ${link.id}`);
  }
  if (updateOutcome.alreadyPaidEntryIds.length > 0) {
    await alertAdmin(
      'Payment link paid for already-paid entries',
      `<p>Session <code>${session.id}</code> paid for entries that were already paid:
       <code>${updateOutcome.alreadyPaidEntryIds.join(', ')}</code> (payment intent
       <code>${paymentIntentId ?? 'unknown'}</code>).</p>
       <p>The invalid entries' fees are queued for refund approval; the service fee is
       never refunded (MYK9-966). ${RESOLVE_INSTEAD_HTML}</p>`,
      { source: 'stripe-webhook', dedupeKey: `payment-link-already-paid-${session.id}` }
    );
  }

  if (updateOutcome.unknownNoOpEntryIds.length > 0) {
    await alertAdmin(
      'Payment link paid but entries did not stamp',
      `<p>Session <code>${session.id}</code> was PAID but these entries did not update
       despite still being present and not clearly paid/inactive:
       <code>${updateOutcome.unknownNoOpEntryIds.join(', ')}</code>.</p>
       <p>The webhook will treat them as invalid for refund safety.</p>`,
      { source: 'stripe-webhook', dedupeKey: `payment-link-unknown-noop-${session.id}` }
    );
  }

  if (updateOutcome.unresolvedEntryIds.length > 0) {
    await alertAdmin(
      'Payment link move-up root could not be reconciled',
      `<p>Session <code>${session.id}</code> was PAID, but these live destination
       entries could not be safely matched to their money roots:
       <code>${updateOutcome.unresolvedEntryIds.join(', ')}</code>.</p>
       <p>The affected lines will be refunded; verify the move-up history before
       restoring or reissuing any payment link.</p>`,
      { source: 'stripe-webhook', dedupeKey: `payment-link-unresolved-root-${session.id}` }
    );
  }

  // The refund itself (decision.action === 'refund') was written with the
  // latch above; these are the cases where no amount could be queued.
  if (invalidEntryIds.length > 0) {
    if (decision.action === 'needs_manual_amount') {
      const copy = paymentLinkNeedsManualAmountAlert({
        sessionId: session.id,
        invalidEntryIds,
        missingFeeEntryIds: decision.missingFeeEntryIds,
      });
      await alertAdmin(copy.title, copy.html, {
        source: 'stripe-webhook',
        dedupeKey: `payment-link-refund-manual-amount-${session.id}`,
      });
    } else if (decision.action === 'cannot_refund') {
      await alertAdmin(
        'Payment link refund could not be queued',
        `<p>Session <code>${session.id}</code> was PAID and has invalid entries
         <code>${invalidEntryIds.join(', ')}</code>, but no refund could be queued:
         <code>${decision.reason}</code>.</p>`,
        { source: 'stripe-webhook', dedupeKey: `payment-link-refund-cannot-refund-${session.id}` }
      );
    }
  }

  // MYK9-2681: the claim's receipt, LAST: once its order (and so its form) is recorded and
  // after every alert above, because a redelivery replays only the receipt and the refund
  // alert. A failed read or send here throws (5xx) and the redelivery retries the receipt.
  await sendPaymentLinkReceipt(paymentLinkReceiptGate(session), session.id);

  console.log(
    `Payment link ${session.id} reconciled: ${paidIds.length} entr${
      paidIds.length === 1 ? 'y' : 'ies'
    } marked paid (show ${link.show_id})`
  );
}
