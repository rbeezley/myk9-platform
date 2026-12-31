// Pays one finish-payment cart line against its existing entry
// (MYK9-2423 split from index.ts).
import { INACTIVE_ENTRY_STATUSES } from '../_shared/entryPaymentReconcile.ts';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { recordChargedEntryFee } from '../_shared/entryFeeRecord.ts';
import { stampWithinFormDue } from './formDuePatches.ts';
import {
  loadPaymentReconciliationEntries as loadPaymentReconciliationEntriesFrom,
  PAYMENT_RECONCILIATION_ENTRY_COLUMNS,
  type PaymentReconciliationEntry,
} from './paymentReconciliationLoader.ts';
import { type CartFulfillmentLine, type FinishPaymentResult } from './cartFulfillment.ts';
import { supabase } from './webhookContext.ts';
import { expireRecoveredEntryPaymentLinks } from './paidEntryHelpers.ts';

/**
 * Pay a Finish Payment line's existing entry in place (its row already
 * exists; create_online_paid_entry would collide with
 * entries_dog_class_unique_idx). An entry this checkout's intent already paid
 * is RECOGNIZED, not paid again: the run is being replayed and its follow-ups
 * (fee record, destination, links) are idempotent. A line that cannot be
 * honored is 'failed' (recorded, and refunded with the overflow); a read or
 * write that cannot be confirmed THROWS, so the redelivery decides it again.
 */
export async function payFinishPaymentLine(
  line: CartFulfillmentLine,
  ctx: { showId: string; paymentIntentId: string; sessionId: string }
): Promise<FinishPaymentResult> {
  const failed = (errorMessage: string): FinishPaymentResult => {
    console.error(`Recovered cart line ${line.cart_item_id} not paid:`, errorMessage);
    return { outcome: 'failed', errorMessage };
  };
  const { data: existingEntry, error: existingEntryError } = await supabase
    .from('entries')
    .select(
      'id, dog_id, class_id, show_id, payment_status, entry_status, entry_fee, moved_from_entry_id, stripe_payment_intent_id'
    )
    .eq('id', line.existing_entry_id)
    .eq('dog_id', line.dog_id)
    .eq('class_id', line.class_id)
    .eq('show_id', ctx.showId)
    .is('deleted_at', null)
    .maybeSingle();
  if (existingEntryError) {
    throw new Error(
      `Could not read recovered entry for cart line ${line.cart_item_id}: ${existingEntryError.message}`
    );
  }
  if (!existingEntry) return failed('Recovered entry was not found in this show');

  const loadedMoneyRoot = await loadPaymentReconciliationEntries([existingEntry.id]);
  if (loadedMoneyRoot.error) {
    throw new Error(
      `Could not reconcile recovered entry ${existingEntry.id}: ${loadedMoneyRoot.error.message}`
    );
  }
  const moneyRootId = loadedMoneyRoot.reconciliationEntryIds[0] ?? existingEntry.id;
  const moneyRoot =
    loadedMoneyRoot.entries.find(entry => entry.id === moneyRootId) ?? existingEntry;
  const paidByThisCheckout =
    moneyRoot.payment_status === 'paid' &&
    moneyRoot.stripe_payment_intent_id === ctx.paymentIntentId;

  if (!paidByThisCheckout) {
    if (existingEntry.payment_status !== 'pending') {
      return failed('Recovered entry is no longer unpaid');
    }
    if (INACTIVE_ENTRY_STATUSES.has(existingEntry.entry_status ?? '')) {
      return failed('Recovered entry is no longer active');
    }
    if (loadedMoneyRoot.blockedEntryIds.includes(existingEntry.id)) {
      return failed('Recovered entry money root could not be reconciled safely');
    }
    if (moneyRoot.payment_status !== 'pending') {
      return failed('Recovered entry money root is no longer unpaid');
    }

    // MYK9-3758: the desk may have taken this money while the Stripe page was open.
    const overDue = await stampWithinFormDue(
      supabase,
      {
        showId: ctx.showId,
        patches: [moneyRoot],
        chargedCentsById: new Map([[moneyRoot.id, line.line_amount_cents]]),
      },
      async ({ overDueEntryIds }) => {
        if (overDueEntryIds.length > 0) return true;
        const { data: updatedEntryRows, error: updateEntryError } = await supabase
          .from('entries')
          .update({
            payment_status: 'paid',
            payment_method: 'online',
            stripe_payment_intent_id: ctx.paymentIntentId,
            // entry_fee is NOT written here: a positive fee was frozen at creation and
            // this line was charged exactly that. A NULL/0 fee is recorded below
            // (recordChargedEntryFee), or the paid entry could never be refunded.
            ...(moneyRoot.id === existingEntry.id &&
            existingEntry.entry_status === 'pending-payment'
              ? { entry_status: 'confirmed' }
              : {}),
          })
          .eq('id', moneyRoot.id)
          .eq('payment_status', 'pending')
          .not('entry_status', 'in', `(${[...INACTIVE_ENTRY_STATUSES].join(',')})`)
          .select('id');
        if (updateEntryError || !updatedEntryRows || updatedEntryRows.length === 0) {
          // Unconfirmed (or the row changed under us): the redelivery re-reads it,
          // and either recognizes it paid by this intent or records why not.
          throw new Error(
            `Recovered entry ${moneyRoot.id} payment update unconfirmed: ${
              updateEntryError?.message ?? 'no row updated'
            }`
          );
        }
        return false;
      }
    );
    if (overDue) return failed('The entry form already holds the money for this entry');
  }

  // The ONE entry_fee write rule (_shared/entryFeeRecord): record the charged
  // amount only where the stored fee is NULL or 0; never overwrite a positive fee.
  const feeRecord = await recordChargedEntryFee(supabase, moneyRoot.id, line.line_amount_cents);
  if (feeRecord.error) {
    console.error(`Could not record the charged fee on entry ${moneyRoot.id}:`, feeRecord.error);
    await alertAdmin(
      'Paid entry fee could not be recorded',
      `<p>Entry <code>${moneyRoot.id}</code> was paid ${(line.line_amount_cents / 100).toFixed(2)} USD
       (checkout <code>${ctx.sessionId}</code>), but the app could not save the fee on it:</p>
       <pre>${feeRecord.error.message}</pre>
       <p>The money was received. Until the fee is saved, the app shows nothing to refund on this
       entry. Ask a developer to set the entry's fee to
       ${(line.line_amount_cents / 100).toFixed(2)}.</p>`,
      { source: 'stripe-webhook', dedupeKey: `entry-fee-record-failed-${moneyRoot.id}` }
    );
  }

  // The live entry carrying this run: the destination the cart named, or
  // (MYK9-639) the one live descendant of a moved root the cart named.
  const liveEntryId =
    moneyRoot.id !== existingEntry.id
      ? existingEntry.id
      : (loadedMoneyRoot.liveEntryIdByRoot[moneyRoot.id] ?? existingEntry.id);
  const liveEntry = loadedMoneyRoot.entries.find(entry => entry.id === liveEntryId);
  if (liveEntryId !== moneyRoot.id && liveEntry?.entry_status === 'pending-payment') {
    const { error: destinationStatusError } = await supabase
      .from('entries')
      .update({ entry_status: 'confirmed' })
      .eq('id', liveEntryId)
      .eq('entry_status', 'pending-payment');
    if (destinationStatusError) {
      console.error(
        `Failed to advance recovered move-up destination ${liveEntryId}:`,
        destinationStatusError
      );
    }
  }

  for (const linkedEntryId of new Set([existingEntry.id, moneyRoot.id, liveEntryId])) {
    await expireRecoveredEntryPaymentLinks(linkedEntryId, ctx.sessionId);
  }

  // Receipts and order history name the live destination the exhibitor
  // bought; the original root remains the payment-bearing row.
  return { outcome: 'paid_existing', entryId: liveEntryId, paidEntryId: moneyRoot.id };
}

// Service-role fetcher for the pure loader in ./paymentReconciliationLoader.ts.
export function loadPaymentReconciliationEntries(entryIds: string[]) {
  return loadPaymentReconciliationEntriesFrom(entryIds, async (column, ids) => {
    const { data, error } = await supabase
      .from('entries')
      .select(PAYMENT_RECONCILIATION_ENTRY_COLUMNS)
      .in(column, ids);
    return { data: (data ?? null) as PaymentReconciliationEntry[] | null, error };
  });
}
