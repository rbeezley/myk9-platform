// The one place the client turns a show's entry window into instants and labels (MYK9-2686,
// plan docs/plan-entry-window-times.md). It mirrors the server's `private.show_entry_window`
// (MYK9-2675) and the Deno copy in `supabase/functions/_shared/showTimeZone.ts`:
//
//   opening = (open day + open time) in the show's zone
//   closing = (close day + close time) in the zone + 1 minute
//
// so a displayed 5:00 PM close accepts through 17:00:59 and refuses from 17:01:00. Not yet open
// is now < opening; closed is now >= closing. The days are stored at midnight UTC and read as
// the day they name; a missing time takes the whole-day default (00:00 / 23:59), which is the
// old calendar-day rule exactly. Callers compare instants, never wall-clock strings.
//
// DST follows Postgres `timestamp AT TIME ZONE` (docs Appendix B.1), not the JavaScript `Date`
// default: a repeated fall-back time takes the offset AFTER the change (standard time), a
// nonexistent spring-forward time the offset BEFORE it. 2:30 AM on 2027-03-14 in
// America/Chicago is 08:30 UTC; 1:30 AM on 2027-11-07 is the second 1:30, 07:30 UTC.
import { formatPremiumClockTime } from '@/features/premium/premiumEntryWindow';

export const DEFAULT_ENTRY_OPEN_TIME = '00:00';
export const DEFAULT_ENTRY_CLOSE_TIME = '23:59';

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;

/** The four stored fields the window is read from; every one may be absent. */
export interface EntryWindowFields {
  entryOpenDate?: string | null | undefined;
  entryOpenTime?: string | null | undefined;
  entryCloseDate?: string | null | undefined;
  entryCloseTime?: string | null | undefined;
}

export interface EntryWindow {
  /** The moment entries open, or null when no opening day is set. */
  opensAt: Date | null;
  /** The first moment entries are refused (close time + 1 minute), or null with no closing day. */
  closesAt: Date | null;
  openDay: string | null;
  closeDay: string | null;
  /** `HH:MM`, the stored time or the whole-day default. */
  openTime: string;
  closeTime: string;
  timeZone: string;
}

export type EntryWindowPhase = 'not_yet_open' | 'open' | 'closed';

/** The calendar day an entry-window value names (the part before `T` or a space), or null. */
export function entryWindowDay(value: string | null | undefined): string | null {
  const day = value?.split(/[T ]/)[0];
  return day && DAY_PATTERN.test(day) ? day : null;
}

/** `HH:MM` from a stored `HH:MM` or `HH:MM:SS`, or `fallback` when it is missing or malformed. */
export function normalizeEntryTime(time: string | null | undefined, fallback: string): string {
  const match = TIME_PATTERN.exec((time ?? '').trim());
  if (!match) return fallback;
  const [, hour, minute] = match;
  if (Number(hour) > 23 || Number(minute) > 59) return fallback;
  return `${hour}:${minute}`;
}

/** The zone's UTC offset (ms, east positive) at `epochMs`. */
function offsetMsAt(epochMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(epochMs));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(p => p.type === type)?.value);
  const wallAsUtc = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second')
  );
  return wallAsUtc - Math.floor(epochMs / 1000) * 1000;
}

/**
 * The instant of wall-clock `time` (`HH:MM` or `HH:MM:SS`) on `day` (`YYYY-MM-DD`) in
 * `timeZone`, resolved as Postgres resolves `timestamp AT TIME ZONE` (see the header). Throws on
 * a malformed day or time, and `RangeError` on an unrecognised zone.
 */
export function instantInTimeZone(day: string, time: string, timeZone: string): Date {
  const d = DAY_PATTERN.exec(day);
  const t = TIME_PATTERN.exec(time);
  if (!d || !t) throw new Error(`instantInTimeZone: bad day or time (${day} ${time})`);
  const wall = Date.UTC(
    Number(d[1]),
    Number(d[2]) - 1,
    Number(d[3]),
    Number(t[1]),
    Number(t[2]),
    Number(t[3] ?? 0)
  );
  // The offsets a day either side; real zones never change offset twice within that span.
  const before = offsetMsAt(wall - ONE_DAY_MS, timeZone);
  const after = offsetMsAt(wall + ONE_DAY_MS, timeZone);
  const fits = (offset: number) => offsetMsAt(wall - offset, timeZone) === offset;
  if (fits(after)) return new Date(wall - after); // ordinary, or repeated: the later offset
  return new Date(wall - before); // nonexistent: the offset before the change
}

/** The show's window as instants, resolved in `timeZone` (the first trial's zone). */
export function resolveEntryWindow(fields: EntryWindowFields, timeZone: string): EntryWindow {
  const openDay = entryWindowDay(fields.entryOpenDate);
  const closeDay = entryWindowDay(fields.entryCloseDate);
  const openTime = normalizeEntryTime(fields.entryOpenTime, DEFAULT_ENTRY_OPEN_TIME);
  const closeTime = normalizeEntryTime(fields.entryCloseTime, DEFAULT_ENTRY_CLOSE_TIME);
  return {
    opensAt: openDay ? instantInTimeZone(openDay, openTime, timeZone) : null,
    closesAt: closeDay
      ? new Date(instantInTimeZone(closeDay, closeTime, timeZone).getTime() + ONE_MINUTE_MS)
      : null,
    openDay,
    closeDay,
    openTime,
    closeTime,
    timeZone,
  };
}

/** Where `now` falls in the window. A side with no day never blocks. */
export function entryWindowPhase(window: EntryWindow, now: Date | number): EntryWindowPhase {
  const ms = typeof now === 'number' ? now : now.getTime();
  if (window.opensAt && ms < window.opensAt.getTime()) return 'not_yet_open';
  if (window.closesAt && ms >= window.closesAt.getTime()) return 'closed';
  return 'open';
}

export function isEntryWindowOpen(window: EntryWindow, now: Date | number): boolean {
  return entryWindowPhase(window, now) === 'open';
}

/** How the day part of a label reads. */
export type EntryMomentDayStyle = 'monthDay' | 'monthDayLong' | 'short' | 'long';

const DAY_STYLE_OPTIONS: Record<EntryMomentDayStyle, Intl.DateTimeFormatOptions> = {
  monthDay: { month: 'short', day: 'numeric' },
  monthDayLong: { month: 'long', day: 'numeric' },
  short: { month: 'short', day: 'numeric', year: 'numeric' },
  long: { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' },
};

/** "8:00 AM" for `HH:MM`; the 12:00 AM midnight is printed like any other time. */
export function formatEntryClock(time: string): string {
  return formatPremiumClockTime(time) ?? time;
}

/** The day alone, as a calendar day (no zone conversion), or '' when `day` is not one. */
export function formatEntryDay(day: string | null, style: EntryMomentDayStyle): string {
  const match = day ? DAY_PATTERN.exec(day) : null;
  if (!match) return '';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toLocaleDateString('en-US', { ...DAY_STYLE_OPTIONS[style], timeZone: 'UTC' });
}

/** "Dec 5 at 8:00 AM": the day and clock time as the secretary typed them, in the show's zone. */
export function formatEntryMoment(
  day: string | null,
  time: string,
  style: EntryMomentDayStyle = 'monthDay'
): string {
  const label = formatEntryDay(day, style);
  return label ? `${label} at ${formatEntryClock(time)}` : '';
}

/** "CST" for the zone at `instant`; '' when the zone has no short name. */
export function entryZoneAbbreviation(instant: Date, timeZone: string): string {
  try {
    return (
      new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
        .formatToParts(instant)
        .find(part => part.type === 'timeZoneName')?.value ?? ''
    );
  } catch {
    return '';
  }
}

/**
 * A moment as the secretary picked it (MYK9-2679): the calendar day and the clock time exactly as
 * chosen, never read back from a converted `Date`. A 5:00 PM pick in Los Angeles during daylight
 * time is midnight UTC the next day as an instant, and a 2:30 AM pick on a spring-forward day is
 * normalized to 3:30 AM by `Date`; carried as text, both store what was typed and the server
 * resolves them (plan section 2).
 */
export interface PickedEntryMoment {
  /** `YYYY-MM-DD`. */
  day: string;
  /** `HH:MM`. */
  time: string;
}

/** The form-side refusal for a window that closes before it opens (MYK9-2679). */
export const ENTRY_WINDOW_CLOSES_BEFORE_OPEN = "The entry window can't close before it opens.";

/**
 * True when the window opens at or after the minute it closes, the server's
 * `entry_dates_out_of_order` (`opens_at >= closes_at`, closes_at being the close minute + 1).
 * Both moments are wall-clock times in the same zone, so the day and time compare as text. A
 * missing time takes the whole-day default; a missing day never blocks.
 */
export function entryMomentsOutOfOrder(fields: EntryWindowFields): boolean {
  const openDay = entryWindowDay(fields.entryOpenDate);
  const closeDay = entryWindowDay(fields.entryCloseDate);
  if (!openDay || !closeDay) return false;
  const open = `${openDay}T${normalizeEntryTime(fields.entryOpenTime, DEFAULT_ENTRY_OPEN_TIME)}`;
  const close = `${closeDay}T${normalizeEntryTime(fields.entryCloseTime, DEFAULT_ENTRY_CLOSE_TIME)}`;
  return open > close;
}
