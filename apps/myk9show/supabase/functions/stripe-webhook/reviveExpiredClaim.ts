// The webhook half of revive_expired_waitlist_claim (MYK9-3746). Dependencies are passed in so
// the decision can be tested without the Deno-only webhook context.

const REVIVE_REFUSALS: Record<string, string> = {
  offer_not_found: 'no wait-list offer is linked to it',
  offer_withdrawn: 'the club withdrew the offer',
  offer_closed: 'the offer was declined or already closed',
  not_claimable: 'the entry is no longer an unpaid expired offer',
  dog_reentered: 'the dog has another entry in this class',
  class_closed: 'the class has started, finished or been cancelled',
  spot_filled: 'the spot has been filled',
};

export interface ReviveClaimDeps {
  rpc: (
    fn: string,
    args: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  alert: (
    subject: string,
    html: string,
    options: { source: string; dedupeKey: string }
  ) => Promise<unknown>;
}

/**
 * A payment that settled after its wait-list offer expired. The database decides and writes in one
 * transaction: true when the entry is now paid and confirmed. Otherwise it stays expired and the
 * charge goes to the refund queue for approval.
 */
export async function reviveExpiredWaitlistClaim(
  deps: ReviveClaimDeps,
  entryId: string,
  paymentIntentId: string | null,
  sessionId: string
): Promise<boolean> {
  const { data: outcome, error } = await deps.rpc('revive_expired_waitlist_claim', {
    p_entry_id: entryId,
    p_payment_intent_id: paymentIntentId,
  });
  if (!error && outcome === 'revived') return true;

  const reason = error
    ? `the spot could not be checked: ${error.message}`
    : (REVIVE_REFUSALS[outcome as string] ?? `unknown answer ${String(outcome)}`);
  console.error(`Paid expired waitlist claim ${entryId} not revived: ${reason}`);
  await deps.alert(
    'Late payment on an expired waitlist offer',
    `<p>Session <code>${sessionId}</code> paid promotion entry <code>${entryId}</code> after its
     offer expired, and it was not revived: ${reason}. The entry stays unpaid and the charge goes
     to the refund queue for approval.</p>`,
    { source: 'stripe-webhook', dedupeKey: `expired-claim-not-revived-${entryId}` }
  );
  return false;
}
