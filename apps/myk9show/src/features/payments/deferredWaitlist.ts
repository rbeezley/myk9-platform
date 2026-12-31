/**
 * MYK9-3891 (owner, 2026-12-31: "Show it before they pay"): one exhibitor's dogs want a class's
 * last spot. The first is paid for; the next is a wait-list request, filed only after Pay holds
 * the first one's spot, because before that the server still sees room and refuses the request
 * ("a spot opened"). These are the words for a deferred request the server did not take: payment
 * does not start, so the exhibitor is never charged for a class while the request beside it is
 * silently lost.
 */

import type {
  CartItemWithDetails,
  CheckoutResult,
  NewCartItem,
  WaitlistEntryResult,
} from '@/store/cartStore';
import { handlerUnavailableMessage, waiverRequiredMessage } from '@/pages/cartErrorCopy';

/** "Pepper's", or "your dog's" when the line carries no name. */
function dogPossessive(item: CartItemWithDetails | undefined): string {
  const name = item?.dog?.call_name?.trim() || item?.dog?.name?.trim();
  return name ? `${name}'s` : "your dog's";
}

function className(item: CartItemWithDetails | undefined): string {
  return item?.class?.name?.trim() || 'this class';
}

/**
 * The sentence for a deferred wait-list request that was not saved, or null when every one was.
 * `result` is what filing the deferred lines returned (null: the filing failed outright).
 */
export function deferredWaitlistRefusal(
  result: CheckoutResult | null,
  deferredItems: readonly CartItemWithDetails[]
): string | null {
  const first = deferredItems[0];
  if (!result) {
    return `We could not save ${dogPossessive(first)} waitlist request for ${className(first)}, so payment did not start and nothing was charged. Try again.`;
  }
  if (result.spotOpened) {
    const item = deferredItems.find(line => line.id === result.spotOpened?.itemId) ?? first;
    return `Good news: a spot opened in ${className(item)}, so ${dogPossessive(item)} entry is no longer a waitlist request. Payment did not start and nothing was charged. Check the total, then pay again.`;
  }
  if (result.handlerUnavailable) {
    return handlerUnavailableMessage(result.handlerUnavailable.className);
  }
  if (result.waiverRequired) return waiverRequiredMessage(result.waiverRequired.message);
  if (result.waitlistRefused) {
    const sentence = result.waitlistRefused.message.trim().replace(/\.?$/, '.');
    return `${sentence} Payment did not start and nothing was charged.`;
  }
  // Every line must come back saved; a line the filing skipped is never paid around.
  const saved = savedDeferredItemIds(deferredItems, result.waitlisted);
  const missing = deferredItems.find(item => !saved.has(item.id));
  if (missing) {
    return `We could not save ${dogPossessive(missing)} waitlist request for ${className(missing)}, so payment did not start and nothing was charged. Try again.`;
  }
  return null;
}

/** The deferred lines a saved wait-list row answers, matched on dog and class. */
export function savedDeferredItemIds(
  deferredItems: readonly CartItemWithDetails[],
  saved: readonly Pick<WaitlistEntryResult, 'dog_id' | 'class_id'>[]
): Set<string> {
  const keys = new Set(saved.map(row => `${row.dog_id}|${row.class_id}`));
  return new Set(
    deferredItems.filter(item => keys.has(`${item.dog_id}|${item.class_id}`)).map(item => item.id)
  );
}

/** A cart line as `addItem` takes it, to put a removed line back as it was. */
export function toNewCartItem(item: CartItemWithDetails): NewCartItem {
  return {
    dogId: item.dog_id,
    classId: item.class_id,
    ...(item.handler_id ? { handlerId: item.handler_id } : {}),
    ...(item.handler_name ? { handlerName: item.handler_name } : {}),
    ...(item.jump_height ? { jumpHeight: item.jump_height } : {}),
    ...(item.special_requests ? { specialRequests: item.special_requests } : {}),
    entryFeeCents: item.entry_fee_cents,
    ...(item.junior_fee_declared ? { juniorFeeDeclared: true } : {}),
  };
}

/** Names the lines that left the cart and could not be put back, or null when none. */
export function unrestoredLinesSentence(lost: readonly CartItemWithDetails[]): string | null {
  if (lost.length === 0) return null;
  const named = lost.map(
    item => `${className(item)} for ${dogPossessive(item).replace(/'s$/, '')}`
  );
  return `Add ${named.join(' and ')} to your entry again to ask for a waitlist place.`;
}
