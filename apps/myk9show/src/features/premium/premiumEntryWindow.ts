/**
 * The premium list's entry window, printed once (MYK9-2611).
 *
 * AKC asks for the date AND time entries open and close (Ch. 3 section 15).
 * `shows.entry_open_date` and `entry_close_date` hold a calendar day (timestamptz stored at
 * midnight UTC, read as its UTC calendar date), never a clock time; see the BOUNDARIES comment
 * in migration 20260918211700_myk9_642_day_of_show_entry_flag.sql ("Entries are still open ON
 * the close date"). `getEntryStatus` and `features/_shared/landing/entryOpenBoundary.ts` treat
 * them as whole days too. So entries open at the start of the open day and close at the end of
 * the close day, as wall-clock time at the show.
 *
 * That rule is the only source of a printed entry time. Nothing may derive a clock time from
 * the stored value: a midnight-UTC timestamp would print a false "12:00 AM" closing. Other
 * registries print the date alone.
 */
import { formatLongDate } from '@/lib/format/dates';
import type { GeneratedPremium } from '@/types/premium-types';

export function formatPremiumDate(d: string): string {
  return formatLongDate(d) || d;
}

export const ENTRY_WINDOW_TIME = { opens: '12:00 AM', closes: '11:59 PM' } as const;

/** The time AKC prints beside an entry boundary, or null for registries that print the date alone. */
export function entryWindowTime(
  boundary: keyof typeof ENTRY_WINDOW_TIME,
  org: string | null | undefined
): string | null {
  return org === 'AKC' ? ENTRY_WINDOW_TIME[boundary] : null;
}

export function formatEntryWindowDate(
  value: string,
  boundary: keyof typeof ENTRY_WINDOW_TIME,
  org: GeneratedPremium['org'] | null | undefined
): string {
  const date = formatPremiumDate(value);
  const time = entryWindowTime(boundary, org);
  return time ? `${date}, ${time}` : date;
}
