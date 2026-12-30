// MYK9-3780: one card page at a time can collect the same money.
//
// Before a Stripe page opens for entries that already exist, reserve_card_page (migration
// 20261230023300) reserves what it will collect. When an older page holds that money the
// newest page wins: the older one is closed at Stripe first, and only Stripe's own answer
// frees its reservation. A paid page is never replaced.
// Deno-free so it runs under vitest.

import { errorCode } from './priorCheckoutSession.ts';

export interface CardPageLine {
  entryId: string;
  /** What this line charges, service fee excluded. */
  cents: number;
}

interface StripePage {
  id: string;
  status: string | null;
  payment_status?: string | null;
  payment_intent?:
    | string
    | { status?: string | null; latest_charge?: string | { refunded?: boolean } | null }
    | null;
}

export interface CardPageDeps {
  /** Service-role supabase client. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- structural slice of supabase-js
  db: any;
  sessions: {
    retrieve(id: string, params: { expand: string[] }): PromiseLike<StripePage>;
    expire(id: string): PromiseLike<unknown>;
  };
  /** The cart this request is checking out: its page link is the caller's to change. */
  ownCartId?: string;
}

export type CardPageRefusal =
  /** The older page was paid (or its payment is settling) and is not recorded yet. */
  | 'paid'
  /** A class asked for is already paid, waived or refunded. */
  | 'not_due'
  /** The form owes less than these lines. */
  | 'over_due'
  /** Another request is opening a page for this money right now. */
  | 'opening'
  /** Stripe or the database did not answer. */
  | 'unavailable';

/** No page was opened, or the one opened was closed again: nobody can be charged. */
export class CardPageRefusedError extends Error {
  constructor(readonly refusal: CardPageRefusal) {
    super(`card page refused: ${refusal}`);
    this.name = 'CardPageRefusedError';
  }
}

export function cardPageRefusalStatus(refusal: CardPageRefusal): 409 | 503 {
  return refusal === 'unavailable' ? 503 : 409;
}

/** How many older pages one request may close. */
const MAX_CLOSED = 12;

function unavailable(what: string, cause: unknown): CardPageRefusedError {
  console.error(`Card page reservation: ${what}:`, cause);
  return new CardPageRefusedError('unavailable');
}

/** `closed` once Stripe can take no payment on the page, or gave all of it back. */
async function closeAtStripe(
  sessions: CardPageDeps['sessions'],
  sessionId: string
): Promise<'closed' | 'paid'> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let page: StripePage;
    try {
      page = await sessions.retrieve(sessionId, { expand: ['payment_intent.latest_charge'] });
    } catch (error) {
      if (errorCode(error) === 'resource_missing') return 'closed';
      throw unavailable(`could not read page ${sessionId}`, error);
    }
    if (page.status === 'expired') return 'closed';
    if (page.status === 'complete') {
      const intent = typeof page.payment_intent === 'object' ? page.payment_intent : null;
      // A payment the webhook could not record is refunded by hand in Stripe, which leaves no
      // order or refund request here. Without this the class could never be paid by card again.
      const charge = intent?.latest_charge;
      if (typeof charge === 'object' && charge?.refunded === true) return 'closed';
      // Complete but unpaid is a delayed method: it still counts until the bank refuses it.
      const failed = intent?.status === 'canceled' || intent?.status === 'requires_payment_method';
      return page.payment_status !== 'paid' && failed ? 'closed' : 'paid';
    }
    if (page.status !== 'open') break;
    try {
      await sessions.expire(sessionId);
      return 'closed';
    } catch (error) {
      // Paid or expired since the read: look once more.
      console.log(`Could not expire page ${sessionId}, reading it again:`, error);
    }
  }
  throw unavailable(`page ${sessionId} would not close`, 'still open');
}

async function closeOlderPage(deps: CardPageDeps, sessionId: string): Promise<void> {
  if ((await closeAtStripe(deps.sessions, sessionId)) === 'paid') {
    throw new CardPageRefusedError('paid');
  }
  const link = await deps.db
    .from('entry_payment_links')
    .update({ status: 'expired', updated_at: new Date().toISOString() })
    .eq('stripe_checkout_session_id', sessionId)
    .eq('status', 'open');
  if (link.error) throw unavailable(`could not close the link of ${sessionId}`, link.error);
  // A cart whose page closed gives back the spots it held for new classes (the unlink trigger).
  let carts = deps.db
    .from('entry_carts')
    .update({ stripe_checkout_session_id: null })
    .eq('stripe_checkout_session_id', sessionId);
  if (deps.ownCartId) carts = carts.neq('id', deps.ownCartId);
  const unlinked = await carts;
  if (unlinked.error) throw unavailable(`could not unlink ${sessionId}`, unlinked.error);
  const freed = await deps.db
    .from('card_page_reservations')
    .delete()
    .eq('stripe_checkout_session_id', sessionId);
  if (freed.error) throw unavailable(`could not free ${sessionId}`, freed.error);
}

/**
 * A page being handed out again may have been closed by a newer one since the caller read it.
 * Checked before it closes anything and again once it holds the money: a newer page closes this
 * one before it reserves, so a dead page can neither close its successor nor be handed out.
 */
async function requireStillOpen(deps: CardPageDeps, sessionId: string): Promise<void> {
  let page: StripePage;
  try {
    page = await deps.sessions.retrieve(sessionId, { expand: [] });
  } catch (error) {
    throw unavailable(`could not read page ${sessionId}`, error);
  }
  if (page.status === 'open') return;
  throw new CardPageRefusedError(page.status === 'complete' ? 'paid' : 'opening');
}

/** Answers how many classes were reserved. */
async function reserve(
  deps: CardPageDeps,
  pageId: string,
  lines: readonly CardPageLine[],
  sessionId: string | null
): Promise<number> {
  for (let closed = 0; ; closed += 1) {
    const { data, error } = await deps.db.rpc('reserve_card_page', {
      p_page_id: pageId,
      p_lines: lines.map(line => ({ entry_id: line.entryId, amount_cents: line.cents })),
      p_session_id: sessionId,
    });
    if (error) throw unavailable('reserve_card_page failed', error);
    const outcome = data?.outcome;
    if (outcome === 'reserved' && typeof data.classes === 'number') return data.classes;
    if (outcome === 'not_due' || outcome === 'over_due' || outcome === 'opening') {
      throw new CardPageRefusedError(outcome);
    }
    if (outcome !== 'conflict' || typeof data.session_id !== 'string') {
      throw unavailable('unexpected answer', data);
    }
    if (closed === MAX_CLOSED) throw unavailable('too many open pages', `${closed} closed`);
    if (sessionId) await requireStillOpen(deps, sessionId);
    await closeOlderPage(deps, data.session_id);
  }
}

/**
 * Reserves the lines, opens the page, and ties the reservation to it. Throws
 * CardPageRefusedError when the page may not be opened; no lines means nothing to reserve.
 */
export async function openReservedCardPage<T extends { id: string }>(
  deps: CardPageDeps,
  lines: readonly CardPageLine[],
  open: () => Promise<T>
): Promise<T> {
  if (lines.length === 0) return open();
  const pageId = crypto.randomUUID();
  const classes = await reserve(deps, pageId, lines, null);

  let page: T;
  try {
    page = await open();
  } catch (error) {
    // Best effort: an untied reservation lapses by itself in two minutes.
    await deps.db.from('card_page_reservations').delete().eq('page_id', pageId);
    throw error;
  }

  const tied = await deps.db
    .from('card_page_reservations')
    .update({ stripe_checkout_session_id: page.id })
    .eq('page_id', pageId)
    .select('page_id');
  if (tied.error || tied.data?.length !== classes) {
    // The page is not counted for every class (another request may have dropped some of its
    // lapsed rows), so its URL must never leave this function.
    try {
      await deps.sessions.expire(page.id);
    } catch (error) {
      console.error(`CRITICAL: could not expire unreserved page ${page.id}:`, error);
    }
    throw unavailable(`could not tie ${page.id}`, tied.error ?? 'reservation lapsed');
  }
  return page;
}

/** Before handing out a page that is already open: it must hold its money, too. */
export async function reserveOpenCardPage(
  deps: CardPageDeps,
  lines: readonly CardPageLine[],
  sessionId: string
): Promise<void> {
  if (lines.length === 0) return;
  await reserve(deps, crypto.randomUUID(), lines, sessionId);
  await requireStillOpen(deps, sessionId);
}
