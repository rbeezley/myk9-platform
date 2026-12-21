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

/** True when any of these orders holds an open wait-list offer, which is unpaid whatever its balance says (MYK9-2816). */
export function hasOpenWaitlistOffer(orders: MyEntry[]): boolean {
  return orders.some(order => order.classes.some(cls => cls.isOpenWaitlistOffer));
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
