/**
 * The one place that turns a show's entry window (two days, two clock times, one zone) into
 * the instants entries open and close, and into the words printed for them (MYK9-2686,
 * docs/plan-entry-window-times.md).
 *
 * Mirrors `private.show_entry_window` on the server:
 * - opening = (open day + open time) in the show's zone;
 * - closing = (close day + close time) in the zone + 1 minute, so a printed 5:00 PM close
 *   accepts through 17:00:59 and refuses from 17:01:00.
 *
 * DST follows Postgres `timestamp AT TIME ZONE`, not the JavaScript `Date` default: a repeated
 * wall time takes the later (standard) offset, a nonexistent one takes the offset in effect
 * before the change. 2:30 AM on 2027-03-14 in America/Chicago is 08:30 UTC.
 *
 * Dates are stored at midnight UTC of the intended day, so only the day part is read. Callers
 * compare instants, never local strings. A show whose times are absent (a cached replica row
 * from before the columns existed) gets the whole-day defaults, 00:00 and 23:59, which is the
 * old rule exactly.
 */

export const DEFAULT_ENTRY_OPEN_TIME = '00:00';
export const DEFAULT_ENTRY_CLOSE_TIME = '23:59';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export interface EntryWindowFields {
  entryOpenDate?: string | null | undefined;
  entryOpenTime?: string | null | undefined;
  entryCloseDate?: string | null | undefined;
  entryCloseTime?: string | null | undefined;
}

export interface EntryWindowMoments {
  /** The instant entries open; `null` when no opening day is set. */
  opensAt: Date | null;
  /** The first instant entries are refused; `null` when no closing day is set. */
  closesAt: Date | null;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function wallClockFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Milliseconds `timeZone` is ahead of UTC at `instantMs` (negative west of Greenwich). */
function zoneOffsetMs(instantMs: number, timeZone: string): number {
  const parts: Record<string, number> = {};
  for (const part of wallClockFormatter(timeZone).formatToParts(new Date(instantMs))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const wall = Date.UTC(
    parts.year ?? 0,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    parts.hour ?? 0,
    parts.minute ?? 0,
    parts.second ?? 0
  );
  return wall - Math.floor(instantMs / 1000) * 1000;
}

/** `YYYY-MM-DD` of a stored entry-window date (a bare day or midnight UTC of it), or null. */
export function entryWindowDay(value: string | null | undefined): string | null {
  const day = value?.split(/[T ]/)[0];
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const [year, month, date] = day.split('-').map(Number);
  const probe = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1));
  return probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === (month ?? 1) - 1 &&
    probe.getUTCDate() === date
    ? day
    : null;
}

/** `{ hours, minutes, seconds }` of an `HH:MM` or `HH:MM:SS` string, or null when malformed. */
export function parseEntryTime(
  value: string | null | undefined
): { hours: number; minutes: number; seconds: number } | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(value?.trim() ?? '');
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return { hours, minutes, seconds };
}

/**
 * The instant at which `day` (`YYYY-MM-DD`) shows `time` on the wall clock in `timeZone`, by
 * the Postgres DST rule above. Throws `RangeError` on an unrecognized zone, like `Intl`.
 */
export function instantInTimeZone(day: string, time: string, timeZone: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  const clock = parseEntryTime(time) ?? { hours: 0, minutes: 0, seconds: 0 };
  const wallMs = Date.UTC(
    year ?? 0,
    (month ?? 1) - 1,
    date ?? 1,
    clock.hours,
    clock.minutes,
    clock.seconds
  );
  // The offsets on either side of the wall time; they differ only across a DST change.
  const before = zoneOffsetMs(wallMs - DAY_MS, timeZone);
  const after = zoneOffsetMs(wallMs + DAY_MS, timeZone);
  const valid = [before, after]
    .map(offset => wallMs - offset)
    .filter(candidate => zoneOffsetMs(candidate, timeZone) === wallMs - candidate);
  // Repeated wall time: both candidates hold, take the later one. A nonexistent wall time
  // (spring forward) has none: take the offset in effect before the change.
  const resolved = valid.length > 0 ? Math.max(...valid) : wallMs - before;
  return new Date(resolved);
}

/** The instants entries open and close, in the show's zone. */
export function getEntryWindowMoments(
  window: EntryWindowFields,
  timeZone: string
): EntryWindowMoments {
  const openDay = entryWindowDay(window.entryOpenDate);
  const closeDay = entryWindowDay(window.entryCloseDate);
  return {
    opensAt: openDay
      ? instantInTimeZone(openDay, window.entryOpenTime ?? DEFAULT_ENTRY_OPEN_TIME, timeZone)
      : null,
    closesAt: closeDay
      ? new Date(
          instantInTimeZone(
            closeDay,
            window.entryCloseTime ?? DEFAULT_ENTRY_CLOSE_TIME,
            timeZone
          ).getTime() + MINUTE_MS
        )
      : null,
  };
}

/** True from the opening instant up to, not including, the closing instant. */
export function isEntryWindowOpen(moments: EntryWindowMoments, now: Date): boolean {
  if (moments.opensAt && now.getTime() < moments.opensAt.getTime()) return false;
  if (moments.closesAt && now.getTime() >= moments.closesAt.getTime()) return false;
  return true;
}

/** "8:00 AM" for `08:00:00`; `null` when the time is absent or malformed. */
export function formatEntryTime(time: string | null | undefined): string | null {
  const clock = parseEntryTime(time);
  if (!clock) return null;
  const hour12 = clock.hours % 12 === 0 ? 12 : clock.hours % 12;
  return `${hour12}:${String(clock.minutes).padStart(2, '0')} ${clock.hours < 12 ? 'AM' : 'PM'}`;
}

/** "Dec 5" for a stored day, with no year and no zone conversion (a day has no zone). */
export function formatEntryWindowDay(value: string | null | undefined): string | null {
  const day = entryWindowDay(value);
  if (!day) return null;
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, date ?? 1).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

/**
 * "Dec 5 at 8:00 AM"; the date alone when no time is known. The time is printed for every
 * show that has one, midnight included (a chosen 12:00 AM cannot be told from a default).
 */
export function formatEntryWindowLabel(
  day: string | null | undefined,
  time: string | null | undefined
): string | null {
  const dayLabel = formatEntryWindowDay(day);
  if (!dayLabel) return null;
  const timeLabel = formatEntryTime(time);
  return timeLabel ? `${dayLabel} at ${timeLabel}` : dayLabel;
}

/** A date already formatted by a family's own formatter, followed by the shared time label. */
export function withEntryTime(dateText: string, timeLabel: string | null | undefined): string {
  return timeLabel ? `${dateText} at ${timeLabel}` : dateText;
}
