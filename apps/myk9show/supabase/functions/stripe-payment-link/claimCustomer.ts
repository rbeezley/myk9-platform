// MYK9-2681: the Stripe customer for a waitlist claim link.
//
// A claimed waitlist place is paid through this link, not the cart. Without a
// customer the Checkout page asked for an email the exhibitor had already given,
// and the webhook could not tell whose entry form the payment belonged to, so the
// entry stayed formless (no confirmation number) and no receipt went out.
//
// When every entry on the link is a waitlist offer made to ONE exhibitor, that
// exhibitor is the payer, whoever asked for the link (the secretary making the
// offer, or the exhibitor pressing Complete payment). Their customer comes from
// the same get-or-create normal checkout uses. Any other link (a mail-in payment
// request, a mix of offers) names no customer, as before.
//
// Deno-free so it runs under vitest; index.ts injects the reads.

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
}

/** The claimant's Stripe customer id (cus_...), or null when the link is not one exhibitor's claim. */
export async function waitlistClaimCustomerId(
  deps: ClaimCustomerDeps,
  entryIds: string[]
): Promise<string | null> {
  if (entryIds.length === 0) return null;
  const offers = await deps.readOfferExhibitors(entryIds);
  const live = offers.filter(row => row.promoted_entry_id && row.exhibitor_id);
  // More than one live offer for one entry is not a payer we can name: no customer.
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
  return deps.getOrCreateCustomer({ id: exhibitor.auth_user_id, email }, exhibitor.person_id);
}
