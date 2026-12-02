import { calendarDateInTimeZone } from '@/utils/calendarDate';
import { entryWindowDay, getEntryWindowMoments } from '@/features/_shared/entryWindowMoment';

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

/** The clock times of the window (`HH:MM:SS`); absent reads as the 00:00 / 23:59 defaults. */
export interface EntryWindowTimes {
  entryOpenTime?: string | null | undefined;
  entryCloseTime?: string | null | undefined;
}

/**
 * How long until the next moment entry status can change, while it still can: the earliest of
 * the next trial-local midnight (the "closes in N days" countdown moves then), the opening
 * moment and the closing moment (MYK9-2686: both fall at the stored clock times, not at
 * midnight). From the closing moment on nothing changes, so `null`, as it is when the window
 * is unknown, and nothing needs scheduling.
 */
export function msUntilEntryDayBoundary(
  entryOpenDate: string | null | undefined,
  entryCloseDate: string | null | undefined,
  timezone: string,
  now: Date,
  times: EntryWindowTimes = {}
): number | null {
  // Without both dates the status is `window_unknown`, which never changes with the clock.
  if (!entryWindowDay(entryOpenDate) || !entryWindowDay(entryCloseDate)) return null;
  const { opensAt, closesAt } = getEntryWindowMoments(
    { entryOpenDate, entryCloseDate, ...times },
    timezone
  );
  const nowMs = now.getTime();
  if (closesAt && nowMs >= closesAt.getTime()) return null;
  const waits = [msUntilNextLocalMidnight(now, timezone)];
  for (const moment of [opensAt, closesAt]) {
    if (moment && moment.getTime() > nowMs) waits.push(moment.getTime() - nowMs);
  }
  return Math.min(...waits);
}
