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

/**
 * The open offers My Shows' show cards carry, keyed by the class row (the offer's promoted entry)
 * that carries each one. ONE classification for the whole page (MYK9-3294): the class row's Decline,
 * the Wait list section (which leaves these out) and the Waitlist chip (which counts each once, as
 * its class row) all read this map. An offer is carried only when BOTH sides say it is open: the
 * wait-list place is offered or being checked, and its entry row is an open offer's unpaid row on
 * the page. Otherwise (offline, a failed read, a co-owner, a declined offer whose row has not
 * refreshed yet) the place stays in the section, where its state is explained.
 */
export function carriedOffers(
  entries: readonly WaitListEntry[],
  orders: ReadonlyArray<{
    classes: ReadonlyArray<{ id: string; isOpenWaitlistOffer?: boolean | undefined }>;
  }>,
  now: Date
): ReadonlyMap<string, WaitListEntry> {
  const openRows = new Set(
    orders.flatMap(order => order.classes.filter(cls => cls.isOpenWaitlistOffer).map(cls => cls.id))
  );
  const map = new Map<string, WaitListEntry>();
  for (const entry of entries) {
    const state = getOfferDisplayState(entry, now);
    if (
      entry.promotedEntryId &&
      openRows.has(entry.promotedEntryId) &&
      (state === 'offered' || state === 'checking')
    )
      map.set(entry.promotedEntryId, entry);
  }
  return map;
}

/** The wait-list places the Wait list section still lists: every place a show card does not carry. */
export function placesOutsideShowCards(
  entries: readonly WaitListEntry[],
  carried: ReadonlyMap<string, WaitListEntry>
): WaitListEntry[] {
  return entries.filter(
    entry => !(entry.promotedEntryId && carried.get(entry.promotedEntryId) === entry)
  );
}

/**
 * Re-read the entries when an open offer closes (declined, expired, withdrawn or paid): its class
 * row was read while it was an open offer, and would otherwise keep reading "Payment needed" beside
 * the section's outcome until a reload.
 */
export function useRefreshEntriesWhenOfferCloses(
  openOfferIds: readonly string[],
  ready: boolean,
  refreshEntries: () => void
): void {
  const seen = React.useRef<ReadonlySet<string> | null>(null);
  const key = [...openOfferIds].sort().join(',');
  React.useEffect(() => {
    if (!ready) return;
    const current = new Set(key ? key.split(',') : []);
    const previous = seen.current;
    seen.current = current;
    if (previous && [...previous].some(id => !current.has(id))) refreshEntries();
  }, [key, ready, refreshEntries]);
}

/** The open offer a class row stands for, with the shared actions; null for any other row. */
export function useRowOffer(
  entryClassId: string
): { offer: WaitListEntry; actions: WaitlistActions } | null {
  const rows = React.useContext(WaitlistOfferRowsContext);
  const offer = rows?.offersByEntryId.get(entryClassId);
  return rows && offer ? { offer, actions: rows.actions } : null;
}
