/**
 * What a waiting refund row says about itself (MYK9-2538): the show, the club,
 * the exhibitor and the reason, in plain words. Pure, so every fallback is
 * tested without a database.
 *
 * Any of the request's links (show, cart, payment link) can be null or point at
 * a row that is gone, and a name lookup can fail. Each case reads as what it is,
 * never a blank or a raw code, and never hides the row or its Approve button.
 */

import { refundKindLabel, type RefundRequest } from './refundRequestsPresentation';

/**
 * The names the lookup found, keyed by the request's link ids. A part is null
 * when its read failed; an id missing from a map means the row is gone.
 */
export interface RefundNameLookup {
  shows: Map<string, { name: string; clubName: string | null }> | null;
  /** cart id to the exhibitor's name, or null when the cart names no person. */
  carts: Map<string, string | null> | null;
  /** payment link id to the names of the exhibitors on its entries. */
  links: Map<string, string[]> | null;
}

export interface RefundRowNames {
  show: string;
  club: string;
  /** Who the entries were for. Not who paid: Stripe refunds the card that paid. */
  exhibitor: string;
  /**
   * 'Exhibitors' when a payment link covered entries for more than one;
   * 'Subscription' for a duplicate premium subscription (MYK9-2497), which
   * has no show or entries.
   */
  exhibitorLabel: 'Exhibitor' | 'Exhibitors' | 'Subscription';
}

export const SHOW_GONE = 'Show no longer on record';
export const SHOW_UNREADABLE = 'Show name could not be read';
export const CLUB_GONE = 'Club not on record';
export const CLUB_UNREADABLE = 'Club name could not be read';
export const EXHIBITOR_GONE = 'Exhibitor not on record';
export const EXHIBITOR_UNREADABLE = 'Exhibitor name could not be read';
export const NAMES_LOADING = 'Looking up names';
export const SUBSCRIPTION_CLUB = 'myK9 Premium';
export const SUBSCRIPTION_SHOW = 'not a show entry';

function showAndClub(
  request: RefundRequest,
  shows: RefundNameLookup['shows']
): Pick<RefundRowNames, 'show' | 'club'> {
  if (!request.showId) return { show: SHOW_GONE, club: CLUB_GONE };
  if (!shows) return { show: SHOW_UNREADABLE, club: CLUB_UNREADABLE };
  const show = shows.get(request.showId);
  if (!show) return { show: SHOW_GONE, club: CLUB_GONE };
  return { show: show.name, club: show.clubName ?? CLUB_GONE };
}

function exhibitor(request: RefundRequest, lookup: RefundNameLookup): string {
  if (request.kind === 'entry_payment_link') {
    if (!request.paymentLinkId) return EXHIBITOR_GONE;
    if (!lookup.links) return EXHIBITOR_UNREADABLE;
    const names = lookup.links.get(request.paymentLinkId);
    return names && names.length > 0 ? names.join(', ') : EXHIBITOR_GONE;
  }
  if (!request.cartId) return EXHIBITOR_GONE;
  if (!lookup.carts) return EXHIBITOR_UNREADABLE;
  return lookup.carts.get(request.cartId) ?? EXHIBITOR_GONE;
}

/** `lookup` undefined: the names are still being read. */
export function resolveRefundRowNames(
  request: RefundRequest,
  lookup: RefundNameLookup | undefined
): RefundRowNames {
  if (request.kind === 'duplicate_subscription') {
    return {
      club: SUBSCRIPTION_CLUB,
      show: SUBSCRIPTION_SHOW,
      exhibitor: request.subscriptionId ?? 'not recorded',
      exhibitorLabel: 'Subscription',
    };
  }
  if (!lookup) {
    return {
      show: NAMES_LOADING,
      club: NAMES_LOADING,
      exhibitor: NAMES_LOADING,
      exhibitorLabel: 'Exhibitor',
    };
  }
  const linkNames =
    request.kind === 'entry_payment_link' && request.paymentLinkId
      ? lookup.links?.get(request.paymentLinkId)
      : undefined;
  return {
    ...showAndClub(request, lookup.shows),
    exhibitor: exhibitor(request, lookup),
    exhibitorLabel: (linkNames?.length ?? 0) > 1 ? 'Exhibitors' : 'Exhibitor',
  };
}

/**
 * Every value the server writes to `refund_requests.reason`, in plain words.
 * Sources: entryPaymentAutoRefund.ts and cartOverflowRefund.ts (full_make_whole,
 * partial_*), refundRequests.ts (no_link_record), unfulfilledChargeRefund.ts
 * (UnfulfilledChargeReason), and claim_abandoned_cart_refund ('cart_' || status,
 * where only abandoned and expired carts are claimable), and
 * queue_duplicate_subscription_refund (duplicate_subscription).
 */
const REASON_TEXT: Record<string, string> = {
  // Not "the whole payment": for a payment link the service fee is kept (MYK9-966).
  full_make_whole:
    'None of the entries paid for could be accepted, so what they cost is owed back.',
  partial_invalid_entries:
    'Some entries on the payment link could no longer be accepted, so their part is owed back.',
  partial_no_service_lines:
    'Some paid classes could not take the entry, so their part is owed back.',
  no_link_record:
    'The payment link was no longer on record when the payment came in, so the whole payment is owed back.',
  cart_abandoned: 'Paid after the cart was abandoned, so no entries were made.',
  cart_expired: 'Paid after the cart had expired, so no entries were made.',
  no_cart: 'Paid, but the cart was not on record, so no entries were made.',
  cart_classes_not_in_show: 'Paid for classes that are not in this show, so no entries were made.',
  paid_amount_mismatch: 'The amount paid did not match the cart total, so no entries were made.',
  cart_not_claimable: 'The cart could not be turned into entries, so no entries were made.',
  stale_checkout: 'Paid on an out-of-date checkout, so no entries were made.',
  show_deleted: 'Paid after the show was deleted, so no entries were made.',
  // MYK9-2497: queue_duplicate_subscription_refund.
  duplicate_subscription:
    'A second premium subscription for a customer who already had one, so its first payment is owed back.',
};

/**
 * What else a request needs besides the refund, or null (MYK9-2497): a
 * duplicate subscription keeps billing until someone cancels it in Stripe,
 * and the refund approval does not cancel it.
 */
export function refundFollowUpText(
  request: Pick<RefundRequest, 'kind' | 'subscriptionId'>
): string | null {
  if (request.kind !== 'duplicate_subscription') return null;
  return `Also cancel subscription ${request.subscriptionId ?? '(see the Stripe customer)'} in the Stripe dashboard, with no prorated refund or credit, or it bills again at renewal. Approving the refund does not cancel it.`;
}

/** An unknown value falls back to what the kind says, never the raw code. */
export function refundReasonText(request: Pick<RefundRequest, 'reason' | 'kind'>): string {
  return REASON_TEXT[request.reason] ?? `${refundKindLabel(request.kind)}.`;
}

/** Test hook: the reasons this module knows. */
export const KNOWN_REFUND_REASONS = Object.keys(REASON_TEXT);

/**
 * Where the refund queue read stands, from the React Query result.
 * `data === undefined` means the queue was NEVER read, which is not an empty
 * queue (MYK9-991). `stale` marks cached rows shown after a failed or paused
 * refetch. Only `ready` with no rows and no `stale` may claim nothing waits.
 */
export type RefundQueueState =
  | { kind: 'loading' }
  | { kind: 'offline' }
  | { kind: 'error' }
  | { kind: 'ready'; requests: RefundRequest[]; stale: 'offline' | 'error' | null };

export function refundQueueState(
  query: {
    data: RefundRequest[] | undefined;
    error: unknown;
    fetchStatus?: string;
  },
  /**
   * The device's connectivity. A read that finished before the connection
   * dropped stays `idle`, not `paused`, until the next fetch is tried, so
   * offline cached rows are a last check as soon as connectivity drops
   * (Codex review on #4625).
   */
  online = true
): RefundQueueState {
  const paused = query.fetchStatus === 'paused' || !online;
  if (query.data === undefined) {
    if (paused) return { kind: 'offline' };
    if (query.error) return { kind: 'error' };
    return { kind: 'loading' };
  }
  const stale = paused ? 'offline' : query.error ? 'error' : null;
  return { kind: 'ready', requests: query.data, stale };
}

export function refundQueueKnownEmpty(state: RefundQueueState): boolean {
  return state.kind === 'ready' && state.stale === null && state.requests.length === 0;
}
