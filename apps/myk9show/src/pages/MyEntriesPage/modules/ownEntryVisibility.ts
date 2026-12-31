/**
 * Which of the exhibitor's own entry rows My Shows lists as entries.
 *
 * @module MyEntriesPage/modules/ownEntryVisibility
 */

import type { EntryClass, MyEntry } from './my-entries-types';
import { isLiveByLifecycle } from './myShowLifecycle';

/**
 * Keep the historical financial record for a deleted show, but do not expose
 * an individually removed entry as if it were still active. The show
 * tombstone is carried by the nested show relation on the online path and by
 * the replicated show mapper when that relation is available.
 */
export function shouldRenderOwnEntry(
  row: Record<string, unknown> & { deleted_at?: string | null }
): boolean {
  if (!row.deleted_at) return true;
  const show = row.show as { deleted_at?: string | null } | null | undefined;
  return Boolean(show?.deleted_at);
}

/**
 * Leave out an open wait-list offer's unpaid entry when its wait-list card is on
 * the page (MYK9-2811). The card is the one place the offer appears until it is
 * paid, with its claim deadline, Review price and pay and Decline; listed as an
 * entry as well, it read "Paid" and "Pending review" over money nobody had
 * paid, and offered "Pull or withdraw" beside the card's Decline.
 *
 * Only when the card is there: offline, after a failed wait-list read, or for
 * a co-owner who did not join the wait list, there is no card, and the row
 * stays listed rather than the offer vanishing. Each offer is its own order
 * (`groupEntriesByOrder`), so hiding it never changes another order's money.
 */
export function hideOffersShownOnWaitlistCards(
  entries: MyEntry[],
  waitlistCards: ReadonlyArray<{ promotedEntryId: string | null }>
): MyEntry[] {
  const cardEntryIds = new Set(
    waitlistCards.flatMap(card => (card.promotedEntryId ? [card.promotedEntryId] : []))
  );
  if (cardEntryIds.size === 0) return entries;
  const visible = entries.filter(
    entry =>
      !(
        entry.classes.length > 0 &&
        entry.classes.every(cls => cls.isOpenWaitlistOffer && cardEntryIds.has(cls.id))
      )
  );
  return visible.length === entries.length ? entries : visible;
}

/**
 * An open wait-list offer THIS viewer has to pay for. Every "Payment needed" asks here: a person who
 * only handles the dog, on a form someone else placed, sees the offer but owes nothing (MYK9-3760).
 */
export function isOfferToPay(cls: EntryClass): boolean {
  return Boolean(cls.isOpenWaitlistOffer) && !cls.formDue?.owedByOther;
}

/** True when any of these orders holds an offer to pay, which is unpaid whatever its balance says (MYK9-2816). */
export function hasOpenWaitlistOffer(orders: MyEntry[]): boolean {
  return orders.some(order => order.classes.some(isOfferToPay));
}

/**
 * True when every class still live on a dog or entry is an open wait-list offer,
 * so the dog's chip and review note speak for the offer alone. A dog that also
 * holds an ordinary entry awaiting the secretary keeps its review messaging.
 */
export function isOpenOfferOnly(classes: EntryClass[]): boolean {
  const live = classes.filter(isLiveByLifecycle);
  return live.length > 0 && live.every(cls => cls.isOpenWaitlistOffer);
}
