/**
 * Open wait-list offers as their show cards see them (MYK9-3294, plan phase 2): an offered spot is
 * a class row in its dog's card, and that row's Options menu holds "Decline this spot". Review
 * price and pay stays in Needs your attention (owner decision, 2026-12-20: one payment button).
 *
 * Provided once by My Shows (`WaitlistOfferRowsProvider`), so the class rows need no new props
 * threaded through the list, the show card and the dog card. Keyed by the offer's promoted entry
 * id, which is the class row's id.
 *
 * @module MyEntriesPage/modules/waitlistOfferContext
 */

import React from 'react';
import type { WaitListEntry } from '@/types/waitlist-types';
import type { WaitlistActions } from './useWaitlistActions';
import { getOfferDisplayState } from './waitlistOfferState';

export interface WaitlistOfferRows {
  offersByEntryId: ReadonlyMap<string, WaitListEntry>;
  actions: WaitlistActions;
}

export const WaitlistOfferRowsContext = React.createContext<WaitlistOfferRows | null>(null);

/** Open offers (offered or being checked) keyed by the entry row their spot became. */
export function offersByPromotedEntry(
  entries: readonly WaitListEntry[],
  now: Date
): ReadonlyMap<string, WaitListEntry> {
  const map = new Map<string, WaitListEntry>();
  for (const entry of entries) {
    const state = getOfferDisplayState(entry, now);
    if (entry.promotedEntryId && (state === 'offered' || state === 'checking'))
      map.set(entry.promotedEntryId, entry);
  }
  return map;
}

/**
 * The wait-list places the Wait list section still lists: every place except an open offer whose
 * entry row is on My Shows, which its show card now carries.
 */
export function placesOutsideShowCards(
  entries: readonly WaitListEntry[],
  orders: ReadonlyArray<{ classes: ReadonlyArray<{ id: string }> }>,
  now: Date
): WaitListEntry[] {
  const offers = offersByPromotedEntry(entries, now);
  const inCards = new Set(
    orders.flatMap(order => order.classes.map(cls => cls.id)).filter(id => offers.has(id))
  );
  return entries.filter(entry => !(entry.promotedEntryId && inCards.has(entry.promotedEntryId)));
}

/** The open offer a class row stands for, with the shared actions; null for any other row. */
export function useRowOffer(
  entryClassId: string
): { offer: WaitListEntry; actions: WaitlistActions } | null {
  const rows = React.useContext(WaitlistOfferRowsContext);
  const offer = rows?.offersByEntryId.get(entryClassId);
  return rows && offer ? { offer, actions: rows.actions } : null;
}
