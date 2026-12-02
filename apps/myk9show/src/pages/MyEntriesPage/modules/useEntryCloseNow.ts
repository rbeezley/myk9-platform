import { useEffect, useState } from 'react';
import { resolveEntryWindow } from '@/features/_shared/entryWindowMoment';
import { MAX_TIMEOUT_MS } from '@/features/_shared/landing/entryOpenBoundary';
import { calendarDayOf, LAST_ZONE_TO_ROLL_OVER } from './showPastInZones';
import type { MyEntry } from './my-entries-types';

/**
 * The page's one "now", refreshed at the next entry-closing instant among `orders` (MYK9-2688),
 * so a My Entries page left open before a 5:00 PM close drops Edit and Change class at 5:01 PM
 * instead of keeping the mount-time clock. One timeout at a time; each wake re-arms the next.
 * Nothing is scheduled once every close is behind us.
 */
export function useEntryCloseNow(
  orders: readonly Pick<MyEntry, 'entryCloseDate' | 'entryCloseTime' | 'entryWindowTimezone'>[],
  enabled: boolean
): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    const current = Date.now();
    let wait: number | null = null;
    for (const order of orders) {
      if (!order.entryCloseDate || Number.isNaN(order.entryCloseDate.getTime())) continue;
      const closesAt = resolveEntryWindow(
        {
          entryCloseDate: calendarDayOf(order.entryCloseDate),
          entryCloseTime: order.entryCloseTime,
        },
        order.entryWindowTimezone || LAST_ZONE_TO_ROLL_OVER
      ).closesAt;
      // A close the stored clock has not reached yet still needs a wake, even when it is
      // already past on the wall clock: the show's zone can arrive after its deadline, and
      // skipping that close would leave Edit and Change class on until a remount.
      if (!closesAt || closesAt.getTime() <= now.getTime()) continue;
      const ahead = Math.max(0, closesAt.getTime() - current);
      if (wait === null || ahead < wait) wait = ahead;
    }
    if (wait === null) return;
    const id = setTimeout(() => setNow(new Date()), Math.min(wait + 250, MAX_TIMEOUT_MS));
    return () => clearTimeout(id);
  }, [orders, enabled, now]);
  return now;
}
