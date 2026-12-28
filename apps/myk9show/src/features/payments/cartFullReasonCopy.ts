/**
 * MYK9-753: say WHICH thing is full when a cart line cannot be paid now.
 *
 * A class can be full because its one judge's day is full (judge-day capacity
 * is per judge per day, across that judge's classes), so "this class is full"
 * alone leaves the exhibitor guessing. The sentence names the judge's day when
 * that is what is full. It is advisory ("right now"): payment re-checks
 * availability on the server.
 */

import { formatWeekdayLongMonthDay } from '@/lib/format/dates';
import type { CartItemWithDetails } from '@/store/cartStore';
import type { CartFullReason } from './cartCapacitySplit';

/** Each named trial of the cart's show, by id. */
export function cartTrialNames(
  trials: readonly { id: string; name?: string | null | undefined }[] | null | undefined
): ReadonlyMap<string, string> {
  return new Map(
    (trials ?? []).flatMap(({ id, name }) => (name?.trim() ? [[id, name.trim()] as const] : []))
  );
}

export function describeCartFullReason(
  reason: CartFullReason | undefined,
  judgeNameById: ReadonlyMap<string, string> = new Map(),
  trialNameById: ReadonlyMap<string, string> = new Map()
): string {
  const byCart = reason?.takenByCart === true;
  if (!reason || reason.kind === 'class') {
    return byCart
      ? "Earlier entries in your cart take this class's last spots right now."
      : 'This class has no spots left right now.';
  }
  if (reason.kind === 'show' || reason.kind === 'trial') {
    const which =
      reason.kind === 'show' ? 'This show' : (trialNameById.get(reason.trialId) ?? 'This trial');
    if (!byCart) {
      return reason.kind === 'show'
        ? `${which} has no entry spots left right now.`
        : `${which} is full right now.`;
    }
    return reason.spotsLeft === 1
      ? `${which} has only 1 entry spot left right now, and earlier entries in your cart take it.`
      : `${which} has only ${reason.spotsLeft} entry spots left right now, and earlier entries in your cart take them.`;
  }

  const day = formatWeekdayLongMonthDay(reason.showDate);
  const judgeName = judgeNameById.get(reason.judgeId);
  const whose = judgeName ? `${judgeName}'s judging day` : "one judge's day";
  const onDay = day ? `${whose} on ${day}` : whose;
  if (byCart) return `Earlier entries in your cart take the last spots on ${onDay} right now.`;
  return `${onDay.charAt(0).toUpperCase()}${onDay.slice(1)} has no spots left right now.`;
}

/**
 * MYK9-3355: what a blocked line asks of the exhibitor. A line whose limit was full before this
 * cart (`takenByCart` unset) is blocked because its class takes no wait list; a line that earlier
 * entries in this cart crowd out just needs removing, whatever its wait-list setting.
 */
export type BlockedCartKind = 'no-waitlist' | 'taken-by-cart' | 'mixed';

export function blockedCartKind(
  blockedItems: readonly CartItemWithDetails[],
  fullReasonByItemId: ReadonlyMap<string, CartFullReason>
): BlockedCartKind {
  const byCart = blockedItems.filter(
    item => fullReasonByItemId.get(item.id)?.takenByCart === true
  ).length;
  if (byCart === 0) return 'no-waitlist';
  return byCart === blockedItems.length ? 'taken-by-cart' : 'mixed';
}

/**
 * The checkout stop when lines are full and take no waitlist: each line with
 * what is full, then the one action that unblocks checkout.
 */
export function describeBlockedCheckout(
  blockedItems: readonly CartItemWithDetails[],
  fullReasonByItemId: ReadonlyMap<string, CartFullReason>,
  judgeNameById?: ReadonlyMap<string, string>,
  trialNameById?: ReadonlyMap<string, string>
): string {
  const lines = blockedItems.map(
    item =>
      `${item.class?.name || 'A class'}: ${describeCartFullReason(
        fullReasonByItemId.get(item.id),
        judgeNameById,
        trialNameById
      )}`
  );
  const one = blockedItems.length === 1;
  const action =
    blockedCartKind(blockedItems, fullReasonByItemId) === 'no-waitlist'
      ? one
        ? 'It is not accepting waitlist entries. Remove it to continue.'
        : 'They are not accepting waitlist entries. Remove them to continue.'
      : one
        ? 'Remove it to continue.'
        : 'Remove them to continue.';
  return `${lines.join(' ')} ${action}`;
}
