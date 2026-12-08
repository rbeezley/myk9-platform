// Helpers shared by the paid-cart and payment-link paths: withdrawal snapshot,
// waitlist offers, recovered links and line-item fees (MYK9-2423 split from index.ts).
import { decideExpiredPromotionClaim } from '../_shared/entryPaymentReconcile.ts';
import { alertAdmin } from '../_shared/alertAdmin.ts';
import { loadEntryPaymentLineItemFeesFromStripe } from '../_shared/entryPaymentLineItems.ts';
import {
  resolveWithdrawalPolicy,
  type ShowWithdrawalColumns,
  type ClubWithdrawalColumns,
} from '../_shared/withdrawalPolicy.ts';
import { type CartOverflowRefundDecision } from '../_shared/cartOverflowRefund.ts';
import { stripe, supabase } from './webhookContext.ts';

/**
 * Handle checkout.session.completed
 * Routes to appropriate handler based on checkout type
 */
// Best-effort: freeze the show's effective withdrawal policy onto freshly-paid
// entries (D3). Runs AFTER the payment write and NEVER throws — a failure here
// (including the policy columns not existing yet, before the migration deploys)
// must not disturb a committed payment. A NULL snapshot leaves the entry's
// column NULL, which the refund flow treats as fully-manual.
export async function stampWithdrawalSnapshot(entryIds: string[], showId: string | null) {
  if (!showId || entryIds.length === 0) return;
  try {
    const { data: show, error } = await supabase
      .from('shows')
      .select(
        'withdrawal_cutoff_date, withdrawal_retention_type, withdrawal_retention_value, withdrawal_policy_notes, clubs(default_withdrawal_retention_type, default_withdrawal_retention_value, default_withdrawal_policy_notes)'
      )
      .eq('id', showId)
      .single();
    if (error || !show) return;

    const rawClub = (show as Record<string, unknown>).clubs;
    const club = (Array.isArray(rawClub) ? rawClub[0] : rawClub) ?? null;
    const snapshot = resolveWithdrawalPolicy(
      show as ShowWithdrawalColumns,
      club as ClubWithdrawalColumns | null
    );
    if (!snapshot) return;

    const { error: stampError } = await supabase
      .from('entries')
      .update({ withdrawal_policy_snapshot: snapshot })
      .in('id', entryIds);
    if (stampError) {
      console.error('withdrawal snapshot stamp failed (non-fatal):', stampError.message);
    }
  } catch (e) {
    console.error('withdrawal snapshot stamp threw (non-fatal):', e);
  }
}

export async function paidExpiredClaimHasReplacementOffer(
  entryId: string,
  sessionId: string
): Promise<boolean> {
  // Whether this claim may revive is decided in ONE place
  // (decideExpiredPromotionClaim); this function only reads what it needs.
  const { data: linkedOffer, error: linkedOfferError } = await supabase
    .from('waitlist_entries')
    .select('id, class_id, status, promoted_entry_id')
    .eq('promoted_entry_id', entryId)
    .maybeSingle();

  const linkedOfferStatus = linkedOfferError
    ? 'unreadable'
    : ((linkedOffer?.status as string | null | undefined) ?? null);
  const first = decideExpiredPromotionClaim({ linkedOfferStatus, replacementOffer: 'not_checked' });

  if (first === 'unverified') {
    console.error(
      `Paid expired waitlist claim ${entryId} has no resolvable waitlist row:`,
      linkedOfferError
    );
    await alertAdmin(
      'Paid expired waitlist claim could not be verified',
      `<p>Session <code>${sessionId}</code> paid expired promotion entry
       <code>${entryId}</code>, but the linked waitlist row could not be loaded.
       The webhook left the entry unpaid so the charge can be refunded.</p>
       ${linkedOfferError ? `<pre>${linkedOfferError.message}</pre>` : ''}`,
      { source: 'stripe-webhook', dedupeKey: `expired-claim-unverified-${entryId}` }
    );
    return true;
  }

  if (first === 'offer_withdrawn') {
    // MYK9-1001 (owner decision 2026-10-05): the club withdrew this offer, so a
    // payment that settled late never confirms the entry. It stays
    // promotion-expired and the charge goes to the refund queue for approval.
    console.error(`Paid expired waitlist claim ${entryId} is for an offer the club withdrew`);
    await alertAdmin(
      'Late payment on a withdrawn waitlist offer',
      `<p>Session <code>${sessionId}</code> paid promotion entry <code>${entryId}</code>
       after the club withdrew its waitlist offer. The webhook left the entry
       unpaid and the charge goes to the refund queue for approval.</p>`,
      { source: 'stripe-webhook', dedupeKey: `expired-claim-withdrawn-${entryId}` }
    );
    return true;
  }

  const { data: replacementOffer, error: replacementError } = await supabase
    .from('waitlist_entries')
    .select('id, promoted_entry_id')
    .eq('class_id', linkedOffer!.class_id)
    .eq('status', 'offered')
    .neq('promoted_entry_id', entryId)
    .limit(1)
    .maybeSingle();

  const second = decideExpiredPromotionClaim({
    linkedOfferStatus,
    replacementOffer: replacementError ? 'unreadable' : replacementOffer ? 'exists' : 'none',
  });

  if (second === 'unverified') {
    console.error(
      `Could not check replacement waitlist offers before reviving ${entryId}:`,
      replacementError
    );
    await alertAdmin(
      'Paid expired waitlist claim collision check failed',
      `<p>Session <code>${sessionId}</code> paid expired promotion entry
       <code>${entryId}</code>, but checking for a replacement offer failed.
       The webhook left the entry unpaid so the charge can be refunded.</p>
       <pre>${replacementError?.message ?? ''}</pre>`,
      { source: 'stripe-webhook', dedupeKey: `expired-claim-collision-check-failed-${entryId}` }
    );
    return true;
  }

  if (second === 'replacement_offer') {
    console.error(
      `Paid expired waitlist claim ${entryId} collided with replacement waitlist offer ${replacementOffer!.id}`
    );
    await alertAdmin(
      'Paid expired waitlist claim collided with a replacement offer',
      `<p>Session <code>${sessionId}</code> paid expired promotion entry
       <code>${entryId}</code>, but waitlist offer <code>${replacementOffer!.id}</code>
       is already active for the same class. The webhook left the expired entry
       unpaid so the charge can be refunded instead of double-selling the spot.</p>`,
      { source: 'stripe-webhook', dedupeKey: `expired-claim-collision-${entryId}` }
    );
    return true;
  }

  // Only an explicit 'revive' stamps the entry; anything else leaves it for the refund queue.
  return second !== 'revive';
}

/**
 * The CART path's offer resolution. A payment link resolves its offers inside
 * queue_payment_link_refund instead, atomic with its latch (MYK9-968).
 */
export async function resolvePaidWaitlistOffers(entryIds: string[], sessionId: string) {
  if (entryIds.length === 0) return;

  const { error } = await supabase
    .from('waitlist_entries')
    .update({ status: 'accepted', updated_at: new Date().toISOString() })
    .in('promoted_entry_id', entryIds)
    .in('status', ['offered', 'expired']);

  if (error) {
    console.error('Cart paid but waitlist row could not be resolved:', error);
    await alertAdmin(
      'Cart paid but waitlist offer stayed open',
      `<p>Session <code>${sessionId}</code> paid entries
       <code>${entryIds.join(', ')}</code>, but resolving the linked
       <code>waitlist_entries.promoted_entry_id</code> rows failed:</p>
       <pre>${error.message}</pre>
       <p>Recovery: mark the matching waitlist row accepted manually so the
       cascade does not offer the spot again.</p>`,
      { source: 'stripe-webhook', dedupeKey: `waitlist-offer-not-resolved-${sessionId}` }
    );
  }
}

export async function expireRecoveredEntryPaymentLinks(entryId: string, sessionId: string) {
  const { data: links, error: linksError } = await supabase
    .from('entry_payment_links')
    .select('id, stripe_checkout_session_id, entry_ids')
    .eq('status', 'open')
    .overlaps('entry_ids', [entryId]);

  if (linksError) {
    await alertAdmin(
      'Recovered entry payment links could not be checked',
      `<p>Entry <code>${entryId}</code> was paid from cart session <code>${sessionId}</code>,
       but its open payment links could not be checked:</p><pre>${linksError.message}</pre>`,
      { source: 'stripe-webhook', dedupeKey: `recovered-entry-link-check-${entryId}` }
    );
    return;
  }

  for (const link of links ?? []) {
    try {
      const { count: unpaidEntryCount, error: unpaidEntriesError } = await supabase
        .from('entries')
        .select('id', { count: 'exact', head: true })
        .in('id', link.entry_ids)
        .eq('payment_status', 'pending')
        .is('deleted_at', null);

      if (unpaidEntriesError) {
        await alertAdmin(
          'Recovered entry payment link status could not be verified',
          `<p>Entry <code>${entryId}</code> was paid from cart session <code>${sessionId}</code>,
           but unpaid entries on link <code>${link.id}</code> could not be checked:</p>
           <pre>${unpaidEntriesError.message}</pre>`,
          { source: 'stripe-webhook', dedupeKey: `recovered-entry-link-unpaid-check-${link.id}` }
        );
        continue;
      }

      // Keep a multi-entry link open while any sibling entry is unpaid.
      if ((unpaidEntryCount ?? 0) > 0) continue;

      const linkSession = await stripe.checkout.sessions.retrieve(link.stripe_checkout_session_id);
      if (linkSession.payment_status === 'paid') {
        await alertAdmin(
          'Recovered entry was paid by more than one checkout',
          `<p>Entry <code>${entryId}</code> was paid by cart session <code>${sessionId}</code>
           while payment-link session <code>${link.stripe_checkout_session_id}</code> was also paid.
           The payment-link webhook must reconcile and refund the duplicate.</p>`,
          { source: 'stripe-webhook', dedupeKey: `recovered-entry-double-payment-${entryId}` }
        );
        continue;
      }

      if (linkSession.status === 'open') {
        await stripe.checkout.sessions.expire(link.stripe_checkout_session_id);
      }

      await supabase
        .from('entry_payment_links')
        .update({ status: 'expired', updated_at: new Date().toISOString() })
        .eq('id', link.id)
        .eq('status', 'open');
    } catch (error) {
      console.error(`Could not expire recovered entry payment link ${link.id}:`, error);
      await alertAdmin(
        'Recovered entry payment link could not be expired',
        `<p>Entry <code>${entryId}</code> was paid from cart session <code>${sessionId}</code>,
         but payment-link session <code>${link.stripe_checkout_session_id}</code> could not be expired.</p>
         <pre>${error instanceof Error ? error.message : String(error)}</pre>`,
        { source: 'stripe-webhook', dedupeKey: `recovered-entry-link-expire-${link.id}` }
      );
    }
  }
}

export async function loadEntryPaymentLineItemFees(
  sessionId: string
): Promise<Map<string, number>> {
  try {
    return await loadEntryPaymentLineItemFeesFromStripe(stripe.checkout.sessions, sessionId);
  } catch (err) {
    console.error(`Could not load line items for payment-link session ${sessionId}:`, err);
  }
  return new Map<string, number>();
}

export function serializeCartOverflowRefundDecision(decision: CartOverflowRefundDecision) {
  if (decision.action === 'none') {
    return {
      action: decision.action,
      paid_amount_cents: decision.paidAmountCents,
    };
  }
  if (decision.action === 'refund') {
    return {
      action: decision.action,
      amount_cents: decision.amountCents,
      paid_amount_cents: decision.paidAmountCents,
      reason: decision.reason,
    };
  }
  if (decision.action === 'needs_manual_amount') {
    return {
      action: decision.action,
      missing_line_ids: decision.missingLineIds,
      paid_amount_cents: decision.paidAmountCents,
    };
  }
  return {
    action: decision.action,
    reason: decision.reason,
    paid_amount_cents: decision.paidAmountCents,
  };
}

/** An entry the payment link planned to stamp, re-read after its update was a no-op. */
export interface NoOpPatchEntry {
  id: string;
  payment_status: string | null;
  entry_status: string | null;
  stripe_payment_intent_id: string | null;
}

/**
 * Re-reads the planned payment-link patches that did not update, so a race
 * becomes an invalid refund candidate. A failed read alerts and returns none:
 * the webhook then treats those entries as invalid for refund safety.
 */
export async function rereadNoOpPatchEntries(
  noOpPatchIds: string[],
  sessionId: string
): Promise<NoOpPatchEntry[]> {
  if (noOpPatchIds.length === 0) return [];
  const { data: noOpEntriesData, error: noOpEntriesError } = await supabase
    .from('entries')
    .select('id, payment_status, entry_status, stripe_payment_intent_id')
    .in('id', noOpPatchIds);
  if (noOpEntriesError) {
    console.error('Failed to re-read no-op entry payment patches:', noOpEntriesError);
    await alertAdmin(
      'Payment link paid but no-op entries could not be re-read',
      `<p>Session <code>${sessionId}</code> was PAID but these planned entry
       stamps did not update and could not be re-read:
       <code>${noOpPatchIds.join(', ')}</code>.</p>
       <pre>${noOpEntriesError.message}</pre>
       <p>The webhook will treat them as invalid for refund safety.</p>`,
      { source: 'stripe-webhook', dedupeKey: `payment-link-noop-reread-failed-${sessionId}` }
    );
    return [];
  }
  return (noOpEntriesData ?? []) as NoOpPatchEntry[];
}
