import { calendarDateInTimeZone } from '@/utils/calendarDate';
import { entryWindowDay, resolveEntryWindow } from '@/features/_shared/entryWindowMoment';

/** The longest delay `setTimeout` accepts. */
export const MAX_TIMEOUT_MS = 2 ** 31 - 1;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Milliseconds until the next calendar-day change in `timezone`, found by bisection on
 * `calendarDateInTimeZone` so DST days and odd offsets need no zone arithmetic.
 */
function msUntilNextLocalMidnight(now: Date, timezone: string): number {
  const today = calendarDateInTimeZone(now, timezone);
  let low = 0;
  let high = DAY_MS + 2 * 60 * 60 * 1000; // a local day is never longer than 26 hours
  while (high - low > 1000) {
    const mid = Math.floor((low + high) / 2);
    if (calendarDateInTimeZone(new Date(now.getTime() + mid), timezone) === today) low = mid;
    else high = mid;
  }
  return high;
}

/** The stored times of the window (`HH:MM` or `HH:MM:SS`); a missing one is the whole-day default. */
export interface EntryWindowTimes {
  entryOpenTime?: string | null | undefined;
  entryCloseTime?: string | null | undefined;
}

/**
 * How long until the next moment entry status can change, while it still can: from now through
 * the first day after the window closes. The boundary is the earliest of the next trial-local
 * midnight (the "closes in N days" label moves there), the opening moment and the closing
 * moment, so a 5:00 PM close wakes the page at 5:01 PM, not at midnight. `null` when the window
 * is unknown or already past its last day, so nothing needs scheduling.
 */
export function msUntilEntryDayBoundary(
  entryOpenDate: string | null | undefined,
  entryCloseDate: string | null | undefined,
  timezone: string,
  now: Date,
  times: EntryWindowTimes = {}
): number | null {
  // Without both dates the status is `window_unknown`, which never changes with the clock.
  const openDay = entryWindowDay(entryOpenDate);
  const closeDay = entryWindowDay(entryCloseDate);
  if (!openDay || !closeDay) return null;
  if (calendarDateInTimeZone(now, timezone) > closeDay) return null;
  const window = resolveEntryWindow({ entryOpenDate, entryCloseDate, ...times }, timezone);
  const ahead = [window.opensAt, window.closesAt]
    .map(moment => (moment ? moment.getTime() - now.getTime() : 0))
    .filter(wait => wait > 0);
  return Math.min(msUntilNextLocalMidnight(now, timezone), ...ahead);
}
