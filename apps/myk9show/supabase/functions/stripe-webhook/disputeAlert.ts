// A chargeback was opened (charge.dispute.created): one operator alert, emailed and
// paged to every site admin's phone (MYK9-1960, through MYK9-2402's channel).
//
// Chargebacks pull platform funds while the payout cron would still pay the club in
// full, so the operator has until the payout settles (end date + 3 days) to mark the
// entries refunded. Alert-only: dispute handling stays manual.
//
// "Once": the alert's dedupe key is the dispute id, so a re-delivered event finds the
// open row, stores nothing, and the database trigger pages nothing. The lock screen shows
// only the kind and the show's name (page-operator renders it from page_kind); the
// amount, reason and payment ids stay in the email and the alert.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import type { AlertPageOptions } from '../_shared/alertAdminCore.ts';

export interface DisputeLike {
  id: string;
  amount: number;
  reason: string;
  payment_intent: string | { id: string } | null;
}

/** `alertAdmin` from `_shared/alertAdmin.ts`, injected (it reads Deno.env at load). */
export type DisputeAlert = (
  subject: string,
  html: string,
  opts: { source: 'stripe-webhook'; dedupeKey: string } & AlertPageOptions
) => Promise<unknown>;

export interface DisputeAlertDeps {
  /** The show the disputed payment's order belongs to; null when none or unreadable. */
  findShowId: (paymentIntentId: string) => Promise<string | null>;
  alertAdmin: DisputeAlert;
}

export function disputeDedupeKey(disputeId: string): string {
  return `dispute-created-${disputeId}`;
}

export async function alertDisputeCreated(
  deps: DisputeAlertDeps,
  dispute: DisputeLike
): Promise<void> {
  const intentId =
    typeof dispute.payment_intent === 'string'
      ? dispute.payment_intent
      : (dispute.payment_intent?.id ?? 'unknown');
  console.error(`CRITICAL: dispute ${dispute.id} created on ${intentId} (${dispute.amount}¢)`);
  // The show's name is the only other lock-screen text; a failed lookup pages without it.
  let showId: string | null = null;
  if (intentId !== 'unknown') {
    try {
      showId = await deps.findShowId(intentId);
    } catch (err) {
      console.error(`Dispute ${dispute.id}: could not read the order's show`, err);
    }
  }
  await deps.alertAdmin(
    'Chargeback opened against an entry payment',
    `<p>Dispute <code>${dispute.id}</code> (${(dispute.amount / 100).toFixed(2)} USD,
     reason: ${dispute.reason}) was opened on payment intent <code>${intentId}</code>.
     Stripe has pulled the funds from the platform balance, but the show's payout
     still counts these entries — if the dispute stands, mark the entries refunded
     BEFORE the payout settles (end date + 3 days) or the club gets paid for a
     charge the platform lost.</p>
     <p>Respond in the Stripe dashboard: Payments → Disputes.</p>`,
    {
      source: 'stripe-webhook',
      dedupeKey: disputeDedupeKey(dispute.id),
      urgent: true,
      pageKind: 'dispute',
      pageShowId: showId,
    }
  );
}

/** The order row's show for a payment intent (stripe_orders.stripe_payment_intent_id is unique). */
export function createDisputeShowLookup(supabase: SupabaseClient): DisputeAlertDeps['findShowId'] {
  return async paymentIntentId => {
    const { data, error } = await supabase
      .from('stripe_orders')
      .select('show_id')
      .eq('stripe_payment_intent_id', paymentIntentId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data?.show_id as string | null | undefined) ?? null;
  };
}
