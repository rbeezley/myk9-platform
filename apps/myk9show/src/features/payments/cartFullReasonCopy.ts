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

export function describeCartFullReason(
  reason: CartFullReason | undefined,
  judgeNameById: ReadonlyMap<string, string> = new Map()
): string {
  if (!reason || reason.kind === 'class') return 'This class has no spots left right now.';
  if (reason.kind === 'show') {
    if (reason.spotsLeft <= 0) return 'This show has no entry spots left right now.';
    return reason.spotsLeft === 1
      ? 'This show has only 1 entry spot left right now, and earlier classes in your cart take it.'
      : `This show has only ${reason.spotsLeft} entry spots left right now, and earlier classes in your cart take them.`;
  }

  const day = formatWeekdayLongMonthDay(reason.showDate);
  const judgeName = judgeNameById.get(reason.judgeId);
  const whose = judgeName ? `${judgeName}'s judging day` : "One judge's day";
  return day
    ? `${whose} on ${day} has no spots left right now.`
    : `${whose} has no spots left right now.`;
}

/**
 * The checkout stop when lines are full and take no waitlist: each line with
 * what is full, then the one action that unblocks checkout.
 */
export function describeBlockedCheckout(
  blockedItems: readonly CartItemWithDetails[],
  fullReasonByItemId: ReadonlyMap<string, CartFullReason>,
  judgeNameById?: ReadonlyMap<string, string>
): string {
  const lines = blockedItems.map(
    item =>
      `${item.class?.name || 'A class'}: ${describeCartFullReason(
        fullReasonByItemId.get(item.id),
        judgeNameById
      )}`
  );
  // MYK9-3355: a line past a show's last spots is held back because the show still has room,
  // not because a wait list is closed.
  const pastShowSpots = blockedItems.every(item => {
    const reason = fullReasonByItemId.get(item.id);
    return reason?.kind === 'show' && reason.spotsLeft > 0;
  });
  const action = pastShowSpots
    ? blockedItems.length === 1
      ? 'Remove it to continue.'
      : 'Remove them to continue.'
    : blockedItems.length === 1
      ? 'It is not accepting waitlist entries. Remove it to continue.'
      : 'They are not accepting waitlist entries. Remove them to continue.';
  return `${lines.join(' ')} ${action}`;
}
