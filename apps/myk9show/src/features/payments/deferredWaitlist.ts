/**
 * MYK9-3891 (owner, 2026-12-31: "Show it before they pay"): one exhibitor's dogs want a class's
 * last spot. The first is paid for; the next is a wait-list request, filed only after Pay holds
 * the first one's spot, because before that the server still sees room and refuses the request
 * ("a spot opened"). These are the words for a deferred request the server did not take: payment
 * does not start, so the exhibitor is never charged for a class while the request beside it is
 * silently lost.
 */

import type { CartItemWithDetails, CheckoutResult } from '@/store/cartStore';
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
  return null;
}
