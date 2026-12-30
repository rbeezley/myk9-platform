/**
 * How My Shows reads one wait-list place (MYK9-3294): its display state, its offer timing line and
 * whether its offer can be paid online. Shared by "Needs your attention", which holds the one
 * "Review price and pay" button, and the wait-list place itself, so the two never disagree.
 *
 * @module MyEntriesPage/modules/waitlistOfferState
 */

import { formatOfferDeadline } from '@/lib/format/offerDeadline';
import { formatEntryDate } from '@/lib/format/dates';
import type { WaitListEntry } from '@/types/waitlist-types';

export type OfferDisplayState =
  'waiting' | 'offered' | 'checking' | 'expired' | 'declined' | 'withdrawn' | 'paid';

export function getOfferDisplayState(entry: WaitListEntry, now: Date): OfferDisplayState {
  if (entry.status === 'declined') return 'declined';
  if (entry.status === 'withdrawn') return 'withdrawn';
  // Only a payment that landed (card webhook, or a recorded mail-in payment) accepts an offer.
  if (entry.status === 'accepted') return 'paid';
  if (entry.status === 'expired') return 'expired';
  if (entry.status !== 'offered') return 'waiting';
  // Mail-in offers keep their stored timestamp but the expiry job never closes them.
  if (entry.joinedVia === 'mail_in') return 'offered';

  const offerDeadline = entry.offerExpiresAt ? Date.parse(entry.offerExpiresAt) : Number.NaN;
  if (Number.isFinite(offerDeadline) && offerDeadline <= now.getTime()) return 'checking';

  return 'offered';
}

/** An open online offer with its promoted entry: the exhibitor can review the price and pay. */
export function isOfferPayableOnline(entry: WaitListEntry, now: Date): boolean {
  return (
    getOfferDisplayState(entry, now) === 'offered' &&
    entry.joinedVia !== 'mail_in' &&
    Boolean(entry.promotedEntryId)
  );
}

/**
 * Mail-in offers have no automatic deadline. Online deadlines use the trial's
 * zone, matching the offer message and email ("claim it by <day, time>"). No
 * countdown: a ticking figure turns a calm offer into pressure. Invalid or
 * missing zones fall back to New York, like the server-side copy.
 */
export function describeOfferTiming(entry: WaitListEntry): string {
  if (entry.joinedVia === 'mail_in') {
    return 'The club is holding this spot while awaiting your payment. Pay the club directly or contact the show secretary.';
  }
  const when = formatOfferDeadline(entry.offerExpiresAt, entry.trialTimezone);
  return when ? `Claim by ${when}` : 'Claim it before the offer ends.';
}

/** "Sat, Dec 19, 2026": the trial day the offered class runs on, or '' when it is not known. */
export function trialDayLabel(entry: WaitListEntry): string {
  return formatEntryDate(entry.trialDate);
}

/** DOM id of the element an offer deep link (`?waitlistOffer=`) lands on. */
export function waitlistOfferTargetId(id: string): string {
  return `waitlist-offer-${id}`;
}

/** Offers that belong in Needs your attention: open (online or mail-in) or being checked. */
export function attentionOffers(entries: readonly WaitListEntry[], now: Date): WaitListEntry[] {
  // A mail-in offer never expires (the club holds the spot), whatever timestamp the row carries.
  const deadline = (entry: WaitListEntry) => {
    if (entry.joinedVia === 'mail_in') return Number.POSITIVE_INFINITY;
    const time = entry.offerExpiresAt ? Date.parse(entry.offerExpiresAt) : Number.NaN;
    return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
  };
  return entries
    .filter(entry => {
      const state = getOfferDisplayState(entry, now);
      return state === 'offered' || state === 'checking';
    })
    .sort((a, b) => deadline(a) - deadline(b));
}
