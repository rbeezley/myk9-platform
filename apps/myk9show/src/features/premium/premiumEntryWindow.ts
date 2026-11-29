import { formatLongDate } from '@/lib/format/dates';
import type { GeneratedPremium } from '../../types/premium-types';

/**
 * MYK9-2611: AKC asks for the date AND time entries open and close (Ch. 3 section 15).
 * `shows.entry_open_date` and `entry_close_date` hold a calendar day (midnight UTC), never a
 * clock time, and the server enforces them as whole days in the show's own timezone: entries
 * are open from the start of the open day and close at the end of the close day. So the time
 * printed is that rule, as wall-clock time at the show, never a time converted from the
 * stored midnight. Other registries print the date alone.
 */
export const ENTRY_WINDOW_TIME = { opens: '12:00 AM', closes: '11:59 PM' } as const;

export function formatEntryWindowDate(
  value: string,
  boundary: keyof typeof ENTRY_WINDOW_TIME,
  org: GeneratedPremium['org'] | null | undefined
): string {
  const date = formatLongDate(value) || value;
  return org === 'AKC' ? `${date}, ${ENTRY_WINDOW_TIME[boundary]}` : date;
}
