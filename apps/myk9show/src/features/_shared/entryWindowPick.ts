// What the entry-period picker hands a writer (MYK9-2679, plan docs/plan-entry-window-times.md
// section 3): the calendar day the secretary clicked and the clock time as typed, kept apart. A
// JavaScript Date cannot carry them. A 5:00 PM close picked in Los Angeles during daylight time is
// midnight UTC the next day, which reads back as the wrong day, and a 2:30 AM pick on a
// spring-forward day becomes 3:30 AM. The server resolves the day and time in the show's zone
// (private.show_entry_window), so every writer sends them exactly as picked.
import { format } from 'date-fns';
import { formatClockTime, parseStoredClockTime } from '@myk9/core';
import { getTrialTimezone } from '@/features/registries';
import { getEntryWindowTimezone, type EntryWindowTrial } from '@/utils/entryWindowDate';
import {
  DEFAULT_ENTRY_CLOSE_TIME,
  DEFAULT_ENTRY_OPEN_TIME,
  normalizeEntryTime,
  resolveEntryWindow,
} from './entryWindowMoment';

export { DEFAULT_ENTRY_CLOSE_TIME, DEFAULT_ENTRY_OPEN_TIME };

/** One end of the entry window as picked: `day` is `YYYY-MM-DD`, `time` is `HH:MM`. */
export interface EntryWindowPick {
  day: string;
  time: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STORED_MIDNIGHT_UTC = /^(\d{4}-\d{2}-\d{2})[T ]00:00:00(?:\.0+)?(?:Z|\+00(?::?00)?)$/;

/**
 * The calendar day an entry value names, or null. A `YYYY-MM-DD` is that day, and a stored
 * value (midnight UTC) is the day in its text. Only a wizard draft saved before MYK9-2679 holds
 * anything else, the picker's instant, and its local day is the day that was picked.
 */
export function entryPickDay(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (DAY.test(text)) return text;
  const stored = STORED_MIDNIGHT_UTC.exec(text)?.[1];
  if (stored) return stored;
  const legacy = new Date(text);
  return Number.isNaN(legacy.getTime()) ? null : format(legacy, 'yyyy-MM-dd');
}

/**
 * One end of a stored or drafted window as the picker shows it, or undefined with no day. A
 * missing time is the whole-day default the server stores (00:00 opening, 23:59 closing), so the
 * picker never shows a time the save would not keep.
 */
export function entryPick(
  value: string | null | undefined,
  time: string | null | undefined,
  end: 'open' | 'close'
): EntryWindowPick | undefined {
  const day = entryPickDay(value);
  if (!day) return undefined;
  const fallback = end === 'open' ? DEFAULT_ENTRY_OPEN_TIME : DEFAULT_ENTRY_CLOSE_TIME;
  return { day, time: normalizeEntryTime(time, fallback) };
}

/** Local midnight of a `YYYY-MM-DD` day. */
function localDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, date ?? 1);
}

/** A local Date for the picker's calendar and label only. Never written anywhere. */
export function entryPickToDate(pick: EntryWindowPick): Date {
  const date = localDay(pick.day);
  const minutes = parseStoredClockTime(pick.time) ?? 0;
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return date;
}

/** The day in `dayPattern` (date-fns), then " at 5:00 PM" when `withTime`; the time as typed. */
export function formatEntryPick(
  pick: EntryWindowPick,
  dayPattern: string,
  withTime = true
): string {
  const day = format(localDay(pick.day), dayPattern);
  const minutes = parseStoredClockTime(pick.time);
  return withTime && minutes !== null ? `${day} at ${formatClockTime(minutes)}` : day;
}

/**
 * The zone the order check resolves a show's window in: a stored zone (the wizard draft's), or the
 * first trial's of a show's trials, read through getTrialTimezone; undefined when the caller holds
 * none (the check then compares the clock text).
 */
export function entryOrderZone(
  source: string | readonly EntryWindowTrial[] | null | undefined
): string | undefined {
  if (!source || source.length === 0) return undefined;
  return typeof source === 'string'
    ? getTrialTimezone({ timezone: source })
    : getEntryWindowTimezone(source);
}

/**
 * True when the window opens after it closes. Mirrors the server's entry_dates_out_of_order
 * (opens_at >= the closing minute plus one), so a same-day window that opens before it closes
 * passes, and so does one that opens and closes in the same minute. With the show's zone both ends
 * resolve as the server resolves them (resolveEntryWindow), so a 2:30 AM opening on a
 * spring-forward day is after a 3:00 AM close. Without one, or with a zone the browser does not
 * know, the wall-clock text typed is compared.
 */
export function entryPicksOutOfOrder(
  open: EntryWindowPick,
  close: EntryWindowPick,
  timeZone?: string
): boolean {
  if (timeZone) {
    try {
      const { opensAt, closesAt } = resolveEntryWindow(
        {
          entryOpenDate: open.day,
          entryOpenTime: open.time,
          entryCloseDate: close.day,
          entryCloseTime: close.time,
        },
        timeZone
      );
      if (opensAt && closesAt) return opensAt.getTime() >= closesAt.getTime();
    } catch {
      // An unknown zone: the text compare below.
    }
  }
  return `${open.day}T${open.time}` > `${close.day}T${close.time}`;
}

/** The words the wizard and Edit Show use for a same-day window that opens after it closes. */
export const ENTRY_TIME_ORDER_MESSAGE = 'Entry close time must be on or after the entry open time';

/** The entry fields of a show, a draft or a form, as stored or picked. */
export interface EntryWindowFields {
  entryOpenDate?: string | null | undefined;
  entryOpenTime?: string | null | undefined;
  entryCloseDate?: string | null | undefined;
  entryCloseTime?: string | null | undefined;
}

const ENTRY_WINDOW_FIELDS = [
  'entryOpenDate',
  'entryOpenTime',
  'entryCloseDate',
  'entryCloseTime',
] as const;

/**
 * ENTRY_TIME_ORDER_MESSAGE when both ends fall on one day and the opening time is after the
 * closing time (resolved in `timeZone` when given), else null. Ends on different days are the
 * date check's to judge.
 */
export function entryTimeOrderError(window: EntryWindowFields, timeZone?: string): string | null {
  const open = entryPick(window.entryOpenDate, window.entryOpenTime, 'open');
  const close = entryPick(window.entryCloseDate, window.entryCloseTime, 'close');
  return open && close && open.day === close.day && entryPicksOutOfOrder(open, close, timeZone)
    ? ENTRY_TIME_ORDER_MESSAGE
    : null;
}

/** The entry fields alone, as a draft opened with them. */
export function entryWindowFieldsOf(window: EntryWindowFields): EntryWindowFields {
  const fields: EntryWindowFields = {};
  for (const field of ENTRY_WINDOW_FIELDS) fields[field] = window[field];
  return fields;
}

/**
 * `updates` without the entry fields that still hold what the draft opened with, so a save that
 * left them alone never writes the opened value over a change that replicated in since. With no
 * snapshot of the draft as opened, every field goes.
 */
export function withoutUneditedEntryWindow<T extends object>(
  updates: T,
  asOpened: EntryWindowFields | null | undefined
): T {
  if (!asOpened) return updates;
  const kept = { ...updates } as Record<string, unknown>;
  for (const field of ENTRY_WINDOW_FIELDS) {
    if ((kept[field] ?? '') === (asOpened[field] ?? '')) delete kept[field];
  }
  return kept as T;
}
