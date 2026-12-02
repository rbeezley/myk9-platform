// MYK9-2681: who a waitlist claim link belongs to.
//
// A claimed waitlist place is paid through this link, not the cart. Without a
// claimant the webhook could not tell whose entry form the payment belonged to,
// so the entry stayed formless (no confirmation number) and no receipt went out.
//
// When every entry on the link is a live waitlist offer made to ONE exhibitor,
// that exhibitor is the claimant, whoever asked for the link. Their customer comes
// from the same get-or-create normal checkout uses. Any other link (a mail-in
// payment request, a mix of offers) has no claimant, as before.
//
// Who opens it decides what Checkout shows (owner, PR #4712, "Split by who opens it"):
//   * the claimant's own signed-in request: the session names their customer, so
//     Checkout fills in their email;
//   * a link the secretary makes is shareable, so it stays a guest Checkout (no
//     customer, no email). The claimant's stripe_customers row id rides in the
//     session's server-only metadata, and the webhook files the order under it.
//
// A failed read is never "no claimant": it throws, and index.ts answers "try again"
// rather than hand out a link whose payment would lose its claimant.
//
// Deno-free so it runs under vitest; index.ts injects the reads.

/** The 503 a failed claimant lookup answers: nothing was made, so trying again is safe. */
export const CLAIMANT_UNRESOLVED_MESSAGE =
  'Could not confirm who this waitlist place belongs to. Please try again in a minute.';

export interface OfferExhibitorRow {
  promoted_entry_id: string | null;
  exhibitor_id: string | null;
}

export interface ClaimExhibitorRow {
  auth_user_id: string | null;
  person_id: string | null;
}

export interface ClaimCustomerDeps {
  /**
   * The LIVE offers (status 'offered', not past their deadline) whose promoted entry is one
   * of these entries. Throws when unreadable.
   */
  readOfferExhibitors: (entryIds: string[]) => Promise<OfferExhibitorRow[]>;
  /** The exhibitor profile, or null when there is none. Throws when unreadable. */
  readExhibitor: (exhibitorId: string) => Promise<ClaimExhibitorRow | null>;
  /** The sign-in email of that account, or null. */
  readAuthEmail: (authUserId: string) => Promise<string | null>;
  /** Normal checkout's get-or-create (stripe_customers); null when it could not. */
  getOrCreateCustomer: (
    user: { id: string; email?: string },
    personId: string
  ) => Promise<string | null>;
  /** stripe_customers.id of that Stripe customer in this mode, or null. Throws when unreadable. */
  readCustomerRowId: (stripeCustomerId: string) => Promise<string | null>;
}

export interface WaitlistClaimant {
  /** The claimant's sign-in account: the caller is the claimant when it matches. */
  authUserId: string;
  /** Their Stripe customer (cus_...). */
  stripeCustomerId: string;
  /** stripe_customers.id of that customer, what stripe_orders.customer_id holds. */
  customerRowId: string;
}

/**
 * The waitlist claimant of these entries, or null when the link is positively not one
 * exhibitor's claim (or the exhibitor has no account to file it under). Throws when any
 * read fails or the claimant's customer cannot be made.
 */
export async function waitlistClaimant(
  deps: ClaimCustomerDeps,
  entryIds: string[]
): Promise<WaitlistClaimant | null> {
  if (entryIds.length === 0) return null;
  const offers = await deps.readOfferExhibitors(entryIds);
  const live = offers.filter(row => row.promoted_entry_id && row.exhibitor_id);
  // More than one live offer for one entry is not a payer we can name: no claimant.
  if (new Set(live.map(row => row.promoted_entry_id)).size !== live.length) return null;
  const exhibitorByEntry = new Map(
    live.map(row => [row.promoted_entry_id as string, row.exhibitor_id as string])
  );
  if (!entryIds.every(id => exhibitorByEntry.has(id))) return null;
  const exhibitorIds = new Set(entryIds.map(id => exhibitorByEntry.get(id)));
  if (exhibitorIds.size !== 1) return null;

  const [exhibitorId] = [...exhibitorIds] as string[];
  const exhibitor = await deps.readExhibitor(exhibitorId);
  if (!exhibitor?.auth_user_id || !exhibitor.person_id) return null;

  const email = (await deps.readAuthEmail(exhibitor.auth_user_id)) ?? undefined;
  const stripeCustomerId = await deps.getOrCreateCustomer(
    { id: exhibitor.auth_user_id, email },
    exhibitor.person_id
  );
  if (!stripeCustomerId) throw new Error('the claimant has no Stripe customer');
  const customerRowId = await deps.readCustomerRowId(stripeCustomerId);
  if (!customerRowId) throw new Error(`no stripe_customers row for ${stripeCustomerId}`);
  return { authUserId: exhibitor.auth_user_id, stripeCustomerId, customerRowId };
}

/** What the Checkout Session carries for a claim: the customer only for the claimant's own request. */
export function claimSessionFields(
  claimant: WaitlistClaimant | null,
  callerUserId: string
): { customerId?: string; claimantCustomerRowId?: string } {
  if (!claimant) return {};
  if (claimant.authUserId === callerUserId) return { customerId: claimant.stripeCustomerId };
  return { claimantCustomerRowId: claimant.customerRowId };
}
