export const DEFAULT_WAITLIST_PAYMENT_DEADLINE_HOURS = 48;

interface QueryResult<T> {
  data: T | null;
  error: { message: string } | null;
}

interface QueryFilter<T> extends PromiseLike<QueryResult<T>> {
  eq(column: string, value: unknown): QueryFilter<T>;
  in(column: string, value: unknown[]): QueryFilter<T>;
  overlaps(column: string, value: unknown[]): QueryFilter<T>;
  select(columns: string): QueryFilter<T>;
  maybeSingle(): PromiseLike<QueryResult<unknown>>;
}

interface QueryBuilder<T> {
  select(columns: string): QueryFilter<T>;
  update(values: Record<string, unknown>): QueryFilter<T>;
}

export interface WaitlistExpirationSupabase {
  from(table: string): QueryBuilder<unknown>;
}

export interface WaitlistExpirationStripe {
  checkout: {
    sessions: {
      retrieve(id: string): PromiseLike<{ status: string | null; payment_status: string | null }>;
      expire(id: string): PromiseLike<unknown>;
    };
  };
}

export interface ExpiredWaitlistOffer {
  id: string;
  promoted_entry_id: string | null;
}

interface PaymentLinkRow {
  id: string;
  stripe_checkout_session_id: string;
}

interface EntryStatusRow {
  entry_status: string | null;
  payment_status: string | null;
}

export function resolveWaitlistPaymentDeadlineHours(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);

  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_WAITLIST_PAYMENT_DEADLINE_HOURS;
  }

  return Math.floor(parsed);
}

export function shouldAbortPaymentLinkExpiration(input: {
  status: string | null;
  paymentStatus: string | null;
}): boolean {
  return input.paymentStatus === 'paid';
}

export async function expireWaitlistOffer(input: {
  supabase: WaitlistExpirationSupabase;
  stripe: WaitlistExpirationStripe | null;
  offer: ExpiredWaitlistOffer;
  nowIso: string;
  terminalStatus?: 'expired' | 'declined';
}): Promise<'expired' | 'paid' | 'error'> {
  const { supabase, stripe, offer, nowIso, terminalStatus = 'expired' } = input;

  if (offer.promoted_entry_id) {
    const linkResult = await expireOpenPaymentLinksForEntry({
      supabase,
      stripe,
      entryId: offer.promoted_entry_id,
      nowIso,
    });
    if (linkResult !== 'expired') return linkResult;

    const entryResult = await closePromotedEntry(supabase, offer.promoted_entry_id, terminalStatus);
    if (entryResult !== 'expired') return entryResult;
  }

  const { error } = await supabase
    .from('waitlist_entries')
    .update({
      status: terminalStatus,
      updated_at: nowIso,
    })
    .eq('id', offer.id)
    .eq('status', 'offered');

  if (error) {
    console.error(`Failed to expire waitlist offer ${offer.id}:`, error);
    return 'error';
  }

  return 'expired';
}

async function closePromotedEntry(
  supabase: WaitlistExpirationSupabase,
  entryId: string,
  terminalStatus: 'expired' | 'declined'
): Promise<'expired' | 'paid' | 'error'> {
  // MYK9-3739: a declined offer's entry is 'not_accepted' (as a withdrawn one is, MYK9-3736);
  // only an offer that ran out of time stays 'promotion-expired', which the secretary reviews.
  // A decline also takes over a 'promotion-expired' entry: the expiry cron can end it first.
  const declined = terminalStatus === 'declined';
  const { data: updatedEntries, error } = await supabase
    .from('entries')
    .update({ entry_status: declined ? 'not_accepted' : 'promotion-expired' })
    .eq('id', entryId)
    .in('entry_status', declined ? ['pending-payment', 'promotion-expired'] : ['pending-payment'])
    .eq('payment_status', 'pending')
    .select('id');

  if (error) {
    console.error(`Failed to close promoted entry ${entryId}:`, error);
    return 'error';
  }

  if (((updatedEntries as unknown[]) ?? []).length > 0) {
    return 'expired';
  }

  const { data: entry, error: rereadError } = await supabase
    .from('entries')
    .select('entry_status, payment_status')
    .eq('id', entryId)
    .maybeSingle();

  if (rereadError) {
    console.error(`Failed to re-read promoted entry ${entryId}:`, rereadError);
    return 'error';
  }

  const status = entry as EntryStatusRow | null;
  if (status?.payment_status === 'paid' || status?.entry_status === 'confirmed') {
    return 'paid';
  }

  return 'expired';
}

/**
 * Close every open Stripe checkout page for a promoted entry, and mark its app
 * payment link expired. 'paid' when Stripe reports a payment: the caller must
 * not close the offer. Shared by the expiry path and withdraw-waitlist-offer,
 * which runs it BEFORE its database transaction (Stripe cannot join it).
 */
export async function expireOpenPaymentLinksForEntry(input: {
  supabase: WaitlistExpirationSupabase;
  stripe: WaitlistExpirationStripe | null;
  entryId: string;
  nowIso: string;
}): Promise<'expired' | 'paid' | 'error'> {
  const { supabase, stripe, entryId, nowIso } = input;
  const { data: rawLinks, error } = await supabase
    .from('entry_payment_links')
    .select('id, stripe_checkout_session_id')
    .eq('status', 'open')
    .overlaps('entry_ids', [entryId]);

  if (error) {
    console.error(`Could not fetch open payment links for promoted entry ${entryId}:`, error);
    return 'error';
  }

  const links = (rawLinks ?? []) as PaymentLinkRow[];
  for (const link of links) {
    if (!stripe) {
      console.error('STRIPE_SECRET_KEY is missing; cannot safely expire payment link');
      return 'error';
    }

    let sessionStatus: string | null = null;
    let paymentStatus: string | null = null;

    try {
      const session = await stripe.checkout.sessions.retrieve(link.stripe_checkout_session_id);
      sessionStatus = session.status ?? null;
      paymentStatus = session.payment_status ?? null;
    } catch (err) {
      console.log(
        `Could not inspect waitlist payment session ${link.stripe_checkout_session_id}:`,
        err
      );
      return 'error';
    }

    if (shouldAbortPaymentLinkExpiration({ status: sessionStatus, paymentStatus })) {
      return 'paid';
    }

    if (sessionStatus && sessionStatus !== 'open') {
      await expireAppPaymentLink(supabase, link.id, nowIso);
      continue;
    }
    if (sessionStatus !== 'open') return 'error';

    try {
      await stripe.checkout.sessions.expire(link.stripe_checkout_session_id);
    } catch (err) {
      let recheckStatus: string | null = null;
      let recheckPaymentStatus: string | null = null;
      try {
        const recheck = await stripe.checkout.sessions.retrieve(link.stripe_checkout_session_id);
        recheckStatus = recheck.status ?? null;
        recheckPaymentStatus = recheck.payment_status ?? null;
      } catch (recheckError) {
        console.log(
          `Could not recheck waitlist payment session ${link.stripe_checkout_session_id}:`,
          recheckError
        );
        return 'error';
      }
      if (
        shouldAbortPaymentLinkExpiration({
          status: recheckStatus,
          paymentStatus: recheckPaymentStatus,
        })
      ) {
        return 'paid';
      }
      if (recheckStatus && recheckStatus !== 'open') {
        await expireAppPaymentLink(supabase, link.id, nowIso);
        continue;
      }
      console.log(
        `Could not expire waitlist payment session ${link.stripe_checkout_session_id}; refusing to close offer:`,
        err
      );
      return 'error';
    }

    await expireAppPaymentLink(supabase, link.id, nowIso);
  }

  return 'expired';
}

async function expireAppPaymentLink(
  supabase: WaitlistExpirationSupabase,
  linkId: string,
  nowIso: string
): Promise<void> {
  await supabase
    .from('entry_payment_links')
    .update({ status: 'expired', updated_at: nowIso })
    .eq('id', linkId);
}
