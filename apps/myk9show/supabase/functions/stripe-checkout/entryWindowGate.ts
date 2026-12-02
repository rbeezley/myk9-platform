// Deno-free (colocated vitest). The entry window gate for stripe-checkout (MYK9-2676).
//
// Gives the same answer as the server's `private.show_entry_window` for every minute
// (MYK9-2675): opening = (open day + open time) in the show's zone; closing = (close day +
// close time) in the zone + 1 minute, so a displayed 5:00 PM close accepts through
// 17:00:59 and refuses from 17:01:00. Not yet open is now < opening; closed is
// now >= closing. The dates are midnight UTC of the intended day, read in UTC; a NULL
// date means no window on that side; a NULL time takes the whole-day default
// (00:00 / 23:59), which is exactly the old calendar-day rule.
import { calendarDateInTimeZone, instantInTimeZone } from '../_shared/showTimeZone.ts';

export const ENTRY_NOT_YET_OPEN_ERROR = 'Online entry has not opened yet for this show.';
export const ENTRY_CLOSED_ERROR = 'Online entry has closed for this show.';

const DEFAULT_OPEN_TIME = '00:00';
const DEFAULT_CLOSE_TIME = '23:59';
const ONE_MINUTE_MS = 60 * 1000;

export interface ShowEntryWindowFields {
  entry_open_date: string | null;
  entry_open_time: string | null;
  entry_close_date: string | null;
  entry_close_time: string | null;
}

function windowInstant(date: string, time: string, timeZone: string): Date {
  return instantInTimeZone(calendarDateInTimeZone(new Date(date), 'UTC'), time, timeZone);
}

/** Why the show's entry window refuses checkout at `now`, or `null` when it is open. */
export function entryWindowRefusal(
  show: ShowEntryWindowFields,
  timeZone: string,
  now: Date
): string | null {
  if (show.entry_open_date) {
    const opensAt = windowInstant(
      show.entry_open_date,
      show.entry_open_time ?? DEFAULT_OPEN_TIME,
      timeZone
    );
    if (now.getTime() < opensAt.getTime()) return ENTRY_NOT_YET_OPEN_ERROR;
  }
  if (show.entry_close_date) {
    const closesAt =
      windowInstant(
        show.entry_close_date,
        show.entry_close_time ?? DEFAULT_CLOSE_TIME,
        timeZone
      ).getTime() + ONE_MINUTE_MS;
    if (now.getTime() >= closesAt) return ENTRY_CLOSED_ERROR;
  }
  return null;
}
