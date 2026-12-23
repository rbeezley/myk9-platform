/**
 * MYK9-3365: what a show's offered wait-list spots mean for the rest of the exhibitor's show
 * page. Every figure and list on the page asks here, so none can count an offer differently.
 *
 * @module components/shows/tabs/showEntries/showOffers
 */

import { getOfferDisplayState } from '@/pages/MyEntriesPage/modules/waitlistOfferState';
import { isOpenWaitlistOfferEntry } from '@/services/entryDisplay/entryDisplaySelectors';
import type { WaitListEntry } from '@/types/waitlist-types';

/**
 * As on My Shows (MYK9-2811): an unpaid offer listed with its wait-list place is not also an
 * entry or a run. True for the entry rows that a place on this page already stands for.
 */
export function listedAsOffer(
  places: readonly Pick<WaitListEntry, 'promotedEntryId'>[]
): (entryId: string, entryStatus: string | null | undefined) => boolean {
  const ids = new Set(places.map(place => place.promotedEntryId));
  return (entryId, entryStatus) => isOpenWaitlistOfferEntry(entryStatus) && ids.has(entryId);
}

/**
 * `due`: a spot can still be paid for. `checking`: its claim time has passed and the server has
 * not closed it yet, so neither "pay" nor "nothing due" can be said.
 */
export type OfferMoney = 'due' | 'checking' | 'none';

export function offerMoney(places: readonly WaitListEntry[], now: Date): OfferMoney {
  const states = places.map(place => getOfferDisplayState(place, now));
  if (states.includes('offered')) return 'due';
  return states.includes('checking') ? 'checking' : 'none';
}
