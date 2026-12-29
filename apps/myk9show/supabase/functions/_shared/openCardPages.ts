// MYK9-3758: the card pages already open for a show. A payment link and a Finish Payment
// page can both be open on one entry form, so each path counts the other's before it opens
// another: together they must not collect more than the form still owes.
// Deno-free (structural client) so it runs under vitest.

/**
 * How long a payment link's Stripe page can be paid. Sessions live at most 24h (min 30 min).
 * A secretary's "pay within N days" intent is tracked by the entry's own deadline, NOT the
 * link: an expired link is re-requested. 23h stays safely under the cap (an exact 24h
 * computed before the network hop can be rejected).
 */
export const LINK_LIFETIME_SECONDS = 23 * 60 * 60;

type OpenRows = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

/** The slice of a supabase-js client this module needs, so tests can fake it. */
export interface OpenCardPageClient {
  from(table: 'entry_payment_links' | 'entry_carts'): {
    select(columns: string): {
      eq(
        column: 'show_id',
        value: string
      ): {
        eq(column: 'status', value: string): { gt(column: string, value: string): OpenRows };
      };
    };
  };
}

export type OpenCardEntries = { ok: true; entryIds: string[] } | { ok: false; message: string };

/** Every existing entry that some open card page for the show can still collect for. */
export async function readOpenCardEntryIds(
  client: OpenCardPageClient,
  showId: string
): Promise<OpenCardEntries> {
  const now = Date.now();
  const linkCutoff = new Date(now - LINK_LIFETIME_SECONDS * 1000).toISOString();
  const [links, carts] = await Promise.all([
    client
      .from('entry_payment_links')
      .select('entry_ids')
      .eq('show_id', showId)
      .eq('status', 'open')
      .gt('created_at', linkCutoff),
    // link_cart_checkout sets a cart's expires_at to its Stripe page's own expiry.
    client
      .from('entry_carts')
      .select('stripe_checkout_session_id, items:entry_cart_items(entry_id)')
      .eq('show_id', showId)
      .eq('status', 'active')
      .gt('expires_at', new Date(now).toISOString()),
  ]);
  const error = links.error ?? carts.error;
  if (error) return { ok: false, message: error.message };
  const linkRows = (links.data ?? []) as { entry_ids: string[] | null }[];
  const cartRows = (carts.data ?? []) as {
    stripe_checkout_session_id: string | null;
    items: { entry_id: string | null }[] | null;
  }[];
  return {
    ok: true,
    entryIds: [
      ...linkRows.flatMap(link => link.entry_ids ?? []),
      ...cartRows
        .filter(cart => cart.stripe_checkout_session_id !== null)
        .flatMap(cart => cart.items ?? [])
        .flatMap(item => item.entry_id ?? []),
    ],
  };
}
